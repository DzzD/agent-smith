import { randomUUID } from 'node:crypto';
import { DbManager } from '../../../app/db/DbManager.js';
import { AgentAdminAgentConnection } from '../../../app/db/models/AgentAdminAgentConnection.js';

export class AdminAgentConnection extends AgentAdminAgentConnection
{
  async list()
  {
    const connection = new AgentAdminAgentConnection(randomUUID());
    try
    {
      await connection.search();
      const connections = [];
      while (await connection.next()) connections.push({ agent_uuid: connection.agentUuid, ...this.#credentials(connection) });
      return connections;
    }
    finally
    {
      connection.close();
    }
  }

  async find(uuid)
  {
    const connection = new AgentAdminAgentConnection(randomUUID());
    try
    {
      await connection.search('agent_uuid = $1', [uuid]);
      if (await connection.next()) return this.#credentials(connection);
    }
    finally
    {
      connection.close();
    }
  }

  #credentials(connection)
  {
    return { endpoint: connection.endpoint, login: connection.login, access_token: connection.accessToken };
  }

  async saveConnection(agent, endpoint, login, token)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const connection = new AgentAdminAgentConnection(connectionUid);
      await connection.search('agent_uuid = $1 FOR UPDATE', [agent.uuid]);
      const exists = await connection.next();
      connection.agentUuid = agent.uuid;
      connection.uid = agent.uid;
      connection.name = agent.name;
      connection.endpoint = endpoint;
      connection.login = login;
      connection.accessToken = { toPostgres: () => token, toJSON: () => '[redacted]' };
      await connection.save(!exists);
      await transaction.commit();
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
