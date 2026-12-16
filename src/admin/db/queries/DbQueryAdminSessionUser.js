import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../../../app/db/DbQueryObject.js';
import { AgentAdminUser } from '../../../app/db/models/AgentAdminUser.js';

export class DbQueryAdminSessionUser extends DbQueryObject
{
  constructor()
  {
    super('agent_smith', randomUUID());
    this._query = `SELECT to_jsonb(u) - 'password_hash' AS account
      FROM public.admin_session s
      JOIN public.admin_user u ON u.uuid = s.user_uuid
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`;
    this.addDbObject(AgentAdminUser, 'account', 'account');
  }

  async find(tokenHash)
  {
    try
    {
      await this.search(null, [tokenHash], { limit: 1 });
      if (!await this.next()) return null;
      const { uuid, login, isAdmin, displayName } = this.account;
      return { uuid, login, is_admin: isAdmin, displayName: displayName || login };
    }
    finally
    {
      this.close();
    }
  }
}
