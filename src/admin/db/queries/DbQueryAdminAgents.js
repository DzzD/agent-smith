import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../../../app/db/DbQueryObject.js';
import { AgentAgent } from '../../../app/db/models/AgentAgent.js';
import { AgentAdminAgentConnection } from '../../../app/db/models/AgentAdminAgentConnection.js';

export class DbQueryAdminAgents extends DbQueryObject
{
  static catalogQuery = `SELECT COALESCE(a.uuid, c.agent_uuid) AS uuid, COALESCE(a.uid, c.uid) AS uid,
    COALESCE(a.name, c.name) AS name, a.uuid IS NOT NULL AS known,
    COALESCE(to_jsonb(a), '{}'::jsonb) AS agent,
    COALESCE(to_jsonb(c) - 'access_token', '{}'::jsonb) AS connection,
    CASE WHEN a.uuid IS NOT NULL THEN a.display_order ELSE c.display_order END AS position
    FROM public.agent a FULL JOIN public.admin_agent_connection c ON c.agent_uuid = a.uuid`;
  static catalogOrder = 'position NULLS LAST, name, uid, uuid';

  constructor(connectionUid = randomUUID())
  {
    super('agent_smith', connectionUid);
    this.addDbObject(AgentAgent, 'agent', 'agent');
    this.addDbObject(AgentAdminAgentConnection, 'connection', 'connection');
  }

  async list(uuid = null)
  {
    this._query = "SELECT uuid, uid, name, to_jsonb(agent) AS agent, '{}'::jsonb AS connection FROM public.agent";
    const agents = [];
    try
    {
      await this.search('($1::uuid IS NULL OR uuid = $1)', [uuid], { order: 'COALESCE(name, uid), uid' });
      while (await this.next())
      {
        const { uuid, uid, name } = this.agent;
        agents.push({ uuid, uid, name });
      }
      return agents;
    }
    finally
    {
      this.close();
    }
  }

  async catalog({ close = true } = {})
  {
    this._query = DbQueryAdminAgents.catalogQuery;
    try
    {
      await this.search(null, [], { order: DbQueryAdminAgents.catalogOrder });
      const agents = [];
      while (await this.next())
      {
        const known = Boolean(this.agent.uuid);
        const connected = Boolean(this.connection.agentUuid);
        const { uid, name } = known ? this.agent : this.connection;
        agents.push({ uuid: known ? this.agent.uuid : this.connection.agentUuid, uid, name, known, connected });
      }
      return { agents };
    }
    finally
    {
      if (close) this.close();
    }
  }
}
