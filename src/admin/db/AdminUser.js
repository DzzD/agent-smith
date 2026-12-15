import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AgentAdminUser } from '../../app/db/models/AgentAdminUser.js';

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
    const [row] = await this.executeStatement(`SELECT uuid, login, is_admin, password_hash,
      COALESCE(NULLIF(display_name, ''), login) AS "displayName" FROM public.admin_user WHERE login = $1 AND active`, [normalized]);
    if (!await this.#matchesPassword(password, row?.password_hash)) return null;
    const { password_hash, ...user } = row;
    return user;
  }

  async create(login, password, isAdmin = false, displayName, active = true)
  {
    const normalized = this.#normalizeLogin(login);
    if (!/^[a-z0-9._@-]{1,100}$/.test(normalized)) throw new TypeError('Invalid username.');
    const name = this.#displayName(displayName ?? normalized);
    const hash = await this.#passwordHash(password);
    if (typeof active !== 'boolean' || (isAdmin && !active)) throw new TypeError('An administrator must be active.');
    const [user] = await this.executeStatement(`INSERT INTO public.admin_user (login, password_hash, is_admin, display_name, active)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (login) DO NOTHING RETURNING uuid, login, is_admin, active, display_name AS "displayName"`,
    [normalized, hash, isAdmin, name, active]);
    return user ?? null;
  }

  async updateProfile(uuid, { displayName, currentPassword = '', password = '' }, sessionHash)
  {
    const name = this.#displayName(displayName);
    let previousHash = null;
    let nextHash = null;
    if (password !== '')
    {
      const [row] = await this.executeStatement('SELECT password_hash FROM public.admin_user WHERE uuid = $1 AND active', [uuid]);
      previousHash = row?.password_hash;
      if (!await this.#matchesPassword(currentPassword, previousHash)) throw new TypeError('The current password is incorrect.');
      nextHash = await this.#passwordHash(password);
    }

    const [user] = await this.executeStatement(`WITH changed AS (
      UPDATE public.admin_user SET display_name = $2, password_hash = COALESCE($3::text, password_hash)
      WHERE uuid = $1 AND active AND ($4::text IS NULL OR password_hash = $4)
      RETURNING uuid, login, is_admin, display_name AS "displayName"
    ), revoked AS (
      DELETE FROM public.admin_session WHERE user_uuid IN (SELECT uuid FROM changed)
      AND $3::text IS NOT NULL AND token_hash <> $5
    ) SELECT * FROM changed`, [uuid, name, nextHash, previousHash, sessionHash]);
    return user ?? null;
  }

  async updateAccount(actorUuid, uuid, { login, displayName, password = '', isAdmin, active })
  {
    const normalized = this.#normalizeLogin(login);
    if (!/^[a-z0-9._@-]{1,100}$/.test(normalized)) throw new TypeError('Invalid username.');
    if (typeof isAdmin !== 'boolean' || typeof active !== 'boolean') throw new TypeError('Invalid role or status.');
    if (isAdmin && !active) throw new TypeError('An administrator must be active.');
    const name = this.#displayName(displayName);
    const hash = password === '' ? null : await this.#passwordHash(password);
    const [user] = await this.executeStatement(`WITH existing AS (
      SELECT uuid, login FROM public.admin_user WHERE uuid = $2 AND uuid <> $1 AND NOT is_admin FOR UPDATE
    ), changed AS (
      UPDATE public.admin_user AS target SET login = $3, display_name = $4,
        password_hash = COALESCE($5::text, target.password_hash), is_admin = $6, active = $7
      FROM existing WHERE target.uuid = existing.uuid
      RETURNING target.uuid, target.login, target.is_admin, target.active, target.display_name AS "displayName",
        ($5::text IS NOT NULL OR existing.login <> $3 OR $6 OR NOT $7) AS revoke_sessions
    ), revoked AS (
      DELETE FROM public.admin_session WHERE user_uuid IN (SELECT uuid FROM changed WHERE revoke_sessions)
    ) SELECT uuid, login, is_admin, active, "displayName" FROM changed`, [actorUuid, uuid, normalized, name, hash, isAdmin, active]);
    return user ?? null;
  }

  list()
  {
    return this.executeStatement(`SELECT uuid, login, is_admin, active, COALESCE(NULLIF(display_name, ''), login) AS "displayName"
      FROM public.admin_user ORDER BY login`, []);
  }

  async setActive(actorUuid, uuid, active)
  {
    const [row] = await this.executeStatement(`WITH changed AS (
      UPDATE public.admin_user SET active = $3 WHERE uuid = $2 AND uuid <> $1 AND NOT is_admin RETURNING uuid
    ), revoked AS (
      DELETE FROM public.admin_session WHERE user_uuid IN (SELECT uuid FROM changed) AND NOT $3::boolean
    ) SELECT uuid FROM changed`, [actorUuid, uuid, active]);
    return Boolean(row);
  }

  async deleteAccount(actorUuid, uuid)
  {
    const [row] = await this.executeStatement(`DELETE FROM public.admin_user WHERE uuid = $2 AND uuid <> $1 AND NOT is_admin RETURNING uuid`,
      [actorUuid, uuid]);
    return Boolean(row);
  }
}
