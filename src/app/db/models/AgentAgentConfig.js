import { randomUUID } from 'node:crypto';
import { DbManager } from '../DbManager.js';
import { CoreAgentAgentConfig } from '../../../core/db/models/CoreAgentAgentConfig.js';

export class AgentAgentConfig extends CoreAgentAgentConfig
{
  get key()
  {
    return this._key;
  }

  get value()
  {
    return this._value;
  }

  async set(agentUuid, key, value, { description = '', connection = null, onlyIfMissing = false } = {})
  {
    const conflict = onlyIfMissing ? 'DO NOTHING' : 'DO UPDATE SET value = EXCLUDED.value';
    await this.executeStatement(`WITH setting AS (
        INSERT INTO public.config_setting (key, description) VALUES ($2, $4)
        ON CONFLICT (key) DO NOTHING
      )
      INSERT INTO public.agent_config (agent_uuid, key, value)
      VALUES ($1, $2, $3::jsonb) ON CONFLICT (agent_uuid, key) ${conflict}`,
    [agentUuid, key, JSON.stringify(value), description], connection);
  }

  async reset(agentUuid, key)
  {
    await this.executeStatement('DELETE FROM public.agent_config WHERE agent_uuid = $1 AND key = $2', [agentUuid, key]);
  }

  async importMissing(agentUuid, settings)
  {
    const connector = DbManager.getConnector(this._databaseName, randomUUID());
    try
    {
      await connector.beginTransaction();
      for (const { key, description, value } of settings)
      {
        if (value !== undefined) await this.set(agentUuid, key, value, { description, connection: connector, onlyIfMissing: true });
      }
      await connector.commit();
    }
    catch (error)
    {
      await connector.rollback().catch(() => {});
      throw error;
    }
    finally
    {
      connector.close();
    }
  }
}
