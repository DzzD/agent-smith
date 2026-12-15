import { createHash, randomBytes } from 'node:crypto';
import { AgentAdminSession } from '../../app/db/models/AgentAdminSession.js';
import { DbQueryAdminSessionUser } from './DbQueryAdminSessionUser.js';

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
    await this.executeStatement(`WITH expired AS (DELETE FROM public.admin_session WHERE expires_at <= now())
      INSERT INTO public.admin_session (token_hash, user_uuid, expires_at) VALUES ($1, $2, $3)`,
    [AdminSession.hashToken(token), userUuid, new Date(Date.now() + this.maxAge)]);
    return token;
  }

  async findUser(token)
  {
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) return null;
    return new DbQueryAdminSessionUser().find(AdminSession.hashToken(token));
  }

  async revoke(token)
  {
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) return;
    await this.executeStatement('DELETE FROM public.admin_session WHERE token_hash = $1', [AdminSession.hashToken(token)]);
  }
}
