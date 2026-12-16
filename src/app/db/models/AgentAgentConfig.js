import { randomUUID } from 'node:crypto';
import { DbManager } from '../DbManager.js';
import { AgentConfigSetting } from './AgentConfigSetting.js';
import { CoreAgentAgentConfig } from '../../../core/db/models/CoreAgentAgentConfig.js';

export class AgentAgentConfig extends CoreAgentAgentConfig
{
  async set(agentUuid, key, value, { description = '' } = {})
  {
    await this.#storeSettings(agentUuid, [{ key, description, value }], false);
  }

  async #store(connectionUid, agentUuid, key, value, description, onlyIfMissing)
  {
    await new AgentConfigSetting(connectionUid).ensure(key, description);
    const config = new AgentAgentConfig(connectionUid);
    await config.search('agent_uuid = $1 AND key = $2 FOR UPDATE', [agentUuid, key]);
    const exists = await config.next();
    if (exists && onlyIfMissing) return;
    config.agentUuid = agentUuid;
    config.key = key;
    config.value = JSON.stringify(value);
    await config.save(!exists);
  }

  async reset(agentUuid, key)
  {
    const config = new AgentAgentConfig(randomUUID());
    try
    {
      await config.search('agent_uuid = $1 AND key = $2', [agentUuid, key]);
      if (await config.next()) await config.delete();
    }
    finally
    {
      config.close();
    }
  }

  async importMissing(agentUuid, settings)
  {
    await this.#storeSettings(agentUuid, settings, true);
  }

  async #storeSettings(agentUuid, settings, onlyIfMissing)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      for (const { key, description, value } of settings)
      {
        if (!onlyIfMissing || value !== undefined) await this.#store(connectionUid, agentUuid, key, value, description, onlyIfMissing);
      }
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
