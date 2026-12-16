import { randomUUID } from 'node:crypto';
import { DbManager } from '../../../app/db/DbManager.js';
import { AgentAgent } from '../../../app/db/models/AgentAgent.js';
import { AgentAdminAgentConnection } from '../../../app/db/models/AgentAdminAgentConnection.js';
import { DbQueryAdminAgents } from './DbQueryAdminAgents.js';

export class DbQueryAdminAgentOrder extends DbQueryAdminAgents
{
  async updateOrder(uuids, previousUuids)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const local = new AgentAgent(connectionUid);
      const remote = new AgentAdminAgentConnection(connectionUid);
      const { agents } = await new DbQueryAdminAgents(connectionUid).catalog({ close: false });
      if (agents.length !== previousUuids.length || agents.some((agent, index) => agent.uuid !== previousUuids[index]))
      {
        await transaction.commit();
        return false;
      }
      const byUuid = new Map(agents.map(agent => [agent.uuid, agent]));
      for (const [index, uuid] of uuids.entries())
      {
        const agent = byUuid.get(uuid);
        if (!agent) continue;
        const model = agent.known ? local : remote;
        await model.search(agent.known ? 'uuid = $1' : 'agent_uuid = $1', [uuid]);
        if (!await model.next()) throw new Error(`Missing agent ${uuid}.`);
        model.displayOrder = index + 1;
        await model.save();
      }
      await transaction.commit();
      return true;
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
}
