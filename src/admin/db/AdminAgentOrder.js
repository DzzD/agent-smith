import { randomUUID } from 'node:crypto';
import { DbManager } from '../../app/db/DbManager.js';
import { DbObject } from '../../app/db/DbObject.js';
import { DbQueryAdminAgents } from './DbQueryAdminAgents.js';

export class AdminAgentOrder extends DbObject
{
  async updateOrder(uuids, previousUuids)
  {
    const transaction = DbManager.getConnector(this._databaseName, randomUUID());
    try
    {
      await transaction.beginTransaction();
      await this.executeStatement('LOCK TABLE public.agent, public.admin_agent_connection IN SHARE ROW EXCLUSIVE MODE', [], transaction);
      const agents = await this.executeStatement(`SELECT uuid FROM (${DbQueryAdminAgents.catalogQuery}) AS catalog
        ORDER BY ${DbQueryAdminAgents.catalogOrder}`, [], transaction);
      if (agents.length !== previousUuids.length || agents.some((agent, index) => agent.uuid !== previousUuids[index]))
      {
        await transaction.rollback();
        return false;
      }
      await this.executeStatement(`WITH ordering AS (SELECT * FROM unnest($1::uuid[]) WITH ORDINALITY AS ordered(uuid, position)),
        local_updates AS (UPDATE public.agent agent SET display_order = ordering.position FROM ordering
          WHERE agent.uuid = ordering.uuid AND agent.display_order IS DISTINCT FROM ordering.position)
        UPDATE public.admin_agent_connection connection SET display_order = ordering.position FROM ordering
        WHERE connection.agent_uuid = ordering.uuid AND connection.display_order IS DISTINCT FROM ordering.position
          AND NOT EXISTS (SELECT 1 FROM public.agent agent WHERE agent.uuid = connection.agent_uuid)`, [uuids], transaction);
      await transaction.commit();
      return true;
    }
    catch (error)
    {
      await transaction.rollback();
      throw error;
    }
    finally
    {
      transaction.close();
    }
  }
}
