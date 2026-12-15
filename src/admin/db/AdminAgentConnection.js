import { DbObject } from '../../app/db/DbObject.js';

export class AdminAgentConnection extends DbObject
{
  list()
  {
    return this.executeStatement('SELECT agent_uuid, endpoint, login, access_token FROM public.admin_agent_connection');
  }

  async find(uuid)
  {
    const [connection] = await this.executeStatement(`SELECT endpoint, login, access_token
      FROM public.admin_agent_connection WHERE agent_uuid = $1`, [uuid]);
    return connection;
  }

  async saveConnection(agent, endpoint, login, token)
  {
    const accessToken = { toPostgres: () => token, toJSON: () => '[redacted]' };
    await this.executeStatement(`INSERT INTO public.admin_agent_connection
      (agent_uuid, uid, name, endpoint, login, access_token) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (agent_uuid) DO UPDATE SET uid = EXCLUDED.uid, name = EXCLUDED.name, endpoint = EXCLUDED.endpoint,
        login = EXCLUDED.login, access_token = EXCLUDED.access_token`,
    [agent.uuid, agent.uid, agent.name, endpoint, login, accessToken]);
  }
}
