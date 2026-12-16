import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DbManager } from '../../../app/db/DbManager.js';
import { AgentAdminSession } from '../../../app/db/models/AgentAdminSession.js';
import { DbQueryAdminSessionUser } from '../queries/DbQueryAdminSessionUser.js';

export class AdminSession extends AgentAdminSession
{
  get maxAge()
  {
    return 30 * 24 * 60 * 60 * 1000;
  }

  static hashToken(token)
  {
    return createHash('sha256').update(token).digest('hex');
  }

  async create(userUuid)
  {
    const token = randomBytes(32).toString('hex');
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      await AdminSession.removeMatching(connectionUid, 'expires_at <= now()', []);
      const session = new AgentAdminSession(connectionUid);
      session.tokenHash = AdminSession.hashToken(token);
      session.userUuid = userUuid;
      session.expiresAt = new Date(Date.now() + this.maxAge);
      await session.save(true);
      await transaction.commit();
      return token;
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

  async findUser(token)
  {
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) return null;
    return new DbQueryAdminSessionUser().find(AdminSession.hashToken(token));
  }

  async revoke(token)
  {
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) return;
    const session = new AgentAdminSession(randomUUID());
    try
    {
      await session.search('token_hash = $1', [AdminSession.hashToken(token)]);
      if (await session.next()) await session.delete();
    }
    finally
    {
      session.close();
    }
  }

  static async removeMatching(connectionUid, where, params)
  {
    const session = new AgentAdminSession(connectionUid);
    await session.search(where, params);
    while (await session.next()) await session.delete();
  }
}
