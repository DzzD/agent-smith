import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../../app/db/DbQueryObject.js';

export class DbQueryAdminAgents extends DbQueryObject
{
  static catalogQuery = `SELECT COALESCE(a.uuid, c.agent_uuid) AS uuid, COALESCE(a.uid, c.uid) AS uid,
    COALESCE(a.name, c.name) AS name, a.uuid IS NOT NULL AS known,
    c.agent_uuid IS NOT NULL AS connected,
    CASE WHEN a.uuid IS NOT NULL THEN a.display_order ELSE c.display_order END AS position
    FROM public.agent a FULL JOIN public.admin_agent_connection c ON c.agent_uuid = a.uuid`;
  static catalogOrder = 'position NULLS LAST, name, uid, uuid';

  constructor()
  {
    super('agent_smith', randomUUID());
    this._query = 'SELECT uuid, uid, name FROM public.agent';
  }

  async list(uuid = null)
  {
    const agents = [];
    try
    {
      await this.search('($1::uuid IS NULL OR uuid = $1)', [uuid], { order: 'COALESCE(name, uid), uid' });
      for (let row; (row = await this.next());) agents.push(row);
      return agents;
    }
    finally
    {
      this.close();
    }
  }

  async catalog()
  {
    this._query = DbQueryAdminAgents.catalogQuery;
    try
    {
      await this.search(null, [], { order: DbQueryAdminAgents.catalogOrder });
      const agents = [];
      for (let row; (row = await this.next());)
      {
        const { position, ...agent } = row;
        agents.push(agent);
      }
      return { agents };
    }
    finally
    {
      this.close();
    }
  }
}
