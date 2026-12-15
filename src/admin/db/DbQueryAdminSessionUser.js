import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../../app/db/DbQueryObject.js';

export class DbQueryAdminSessionUser extends DbQueryObject
{
  constructor()
  {
    super('agent_smith', randomUUID());
    this._query = `SELECT u.uuid, u.login, u.is_admin, COALESCE(NULLIF(u.display_name, ''), u.login) AS "displayName"
      FROM public.admin_session s
      JOIN public.admin_user u ON u.uuid = s.user_uuid
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`;
  }

  async find(tokenHash)
  {
    try
    {
      await this.search(null, [tokenHash], { limit: 1 });
      return await this.next();
    }
    finally
    {
      this.close();
    }
  }
}
