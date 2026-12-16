import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AgentAdminUser } from '../../../app/db/models/AgentAdminUser.js';
import { DbManager } from '../../../app/db/DbManager.js';
import { AdminSession } from './AdminSession.js';

export class AdminUser extends AgentAdminUser
{
  #normalizeLogin(login)
  {
    return typeof login === 'string' ? login.trim().toLowerCase() : '';
  }

  #displayName(value)
  {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || name.length > 255) throw new TypeError('Invalid display name.');
    return name;
  }

  async #matchesPassword(password, passwordHash)
  {
    if (typeof password !== 'string' || password.length > 512) return false;
    const [salt, hash] = passwordHash?.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
    const candidate = await promisify(scrypt)(password, salt, 64);
    return timingSafeEqual(candidate, Buffer.from(hash, 'hex')) && Boolean(passwordHash);
  }

  async #passwordHash(password)
  {
    if (typeof password !== 'string' || password.length < 12 || password.length > 512)
    {
      throw new TypeError('The password must contain between 12 and 512 characters.');
    }
    const salt = randomBytes(16).toString('hex');
    const hash = await promisify(scrypt)(password, salt, 64);
    return `${salt}:${hash.toString('hex')}`;
  }

  async authenticate(login, password)
  {
    const normalized = this.#normalizeLogin(login);
    if (!/^[a-z0-9._@-]{1,100}$/.test(normalized) || typeof password !== 'string' || password.length > 512) return null;
    const user = new AgentAdminUser(randomUUID());
    try
    {
      await user.search('login = $1 AND active', [normalized]);
      const found = await user.next();
      if (!await this.#matchesPassword(password, found ? user.passwordHash : null)) return null;
      return this.#publicUser(user);
    }
    finally
    {
      user.close();
    }
  }

  async create(login, password, isAdmin = false, displayName, active = true)
  {
    const normalized = this.#normalizeLogin(login);
    if (!/^[a-z0-9._@-]{1,100}$/.test(normalized)) throw new TypeError('Invalid username.');
    const name = this.#displayName(displayName ?? normalized);
    const hash = await this.#passwordHash(password);
    if (typeof active !== 'boolean' || (isAdmin && !active)) throw new TypeError('An administrator must be active.');
    const connectionUid = randomUUID();
    const user = new AgentAdminUser(connectionUid);
    user.login = normalized;
    user.passwordHash = hash;
    user.isAdmin = isAdmin;
    user.displayName = name;
    user.active = active;
    try
    {
      await user.save(true);
      return this.#publicUser(user, true);
    }
    catch (error)
    {
      if (error.originalError?.constraint === 'admin_user_login_key') return null;
      throw error;
    }
    finally
    {
      DbManager.releaseConnection(connectionUid);
    }
  }

  async updateProfile(uuid, { displayName, currentPassword = '', password = '' }, sessionHash)
  {
    const name = this.#displayName(displayName);
    return this.#modify('uuid = $1 AND active FOR UPDATE', [uuid], async (user, connectionUid) =>
    {
      if (password !== '')
      {
        if (!await this.#matchesPassword(currentPassword, user.passwordHash)) throw new TypeError('The current password is incorrect.');
        const hash = await this.#passwordHash(password);
        user.passwordHash = hash;
        await AdminSession.removeMatching(connectionUid, 'user_uuid = $1 AND token_hash <> $2', [uuid, sessionHash]);
      }
      user.displayName = name;
      await user.save();
      return this.#publicUser(user);
    });
  }

  async updateAccount(actorUuid, uuid, { login, displayName, password = '', isAdmin, active })
  {
    const normalized = this.#normalizeLogin(login);
    if (!/^[a-z0-9._@-]{1,100}$/.test(normalized)) throw new TypeError('Invalid username.');
    if (typeof isAdmin !== 'boolean' || typeof active !== 'boolean') throw new TypeError('Invalid role or status.');
    if (isAdmin && !active) throw new TypeError('An administrator must be active.');
    const name = this.#displayName(displayName);
    const hash = password === '' ? null : await this.#passwordHash(password);
    return this.#modifyAccount(actorUuid, uuid, async (user, connectionUid) =>
    {
      const revoke = hash !== null || user.login !== normalized || isAdmin || !active;
      user.login = normalized;
      user.displayName = name;
      if (hash !== null) user.passwordHash = hash;
      user.isAdmin = isAdmin;
      user.active = active;
      await user.save();
      if (revoke) await AdminSession.removeMatching(connectionUid, 'user_uuid = $1', [uuid]);
      return this.#publicUser(user, true);
    });
  }

  async list()
  {
    const user = new AgentAdminUser(randomUUID());
    try
    {
      await user.search(null, [], { order: 'login' });
      const users = [];
      while (await user.next()) users.push(this.#publicUser(user, true));
      return users;
    }
    finally
    {
      user.close();
    }
  }

  async setActive(actorUuid, uuid, active)
  {
    return Boolean(await this.#modifyAccount(actorUuid, uuid, async (user, connectionUid) =>
    {
      user.active = active;
      await user.save();
      if (!active) await AdminSession.removeMatching(connectionUid, 'user_uuid = $1', [uuid]);
      return true;
    }));
  }

  async deleteAccount(actorUuid, uuid)
  {
    return Boolean(await this.#modifyAccount(actorUuid, uuid, user => user.delete()));
  }

  #modifyAccount(actorUuid, uuid, operation)
  {
    return this.#modify('uuid = $2 AND uuid <> $1 AND NOT is_admin FOR UPDATE', [actorUuid, uuid], operation);
  }

  async #modify(where, params, operation)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const user = new AgentAdminUser(connectionUid);
      await user.search(where, params);
      const result = await user.next() ? await operation(user, connectionUid) : null;
      await transaction.commit();
      return result;
    }
    catch (error)
    {
      await transaction.rollback().catch(() => {});
      throw error;
    }
    finally
    {
      transaction.close();
    }
  }

  #publicUser(user, includeActive = false)
  {
    const { uuid, login, isAdmin, displayName, active } = user;
    return { uuid, login, is_admin: isAdmin, displayName: displayName || login, ...(includeActive ? { active } : {}) };
  }
}
