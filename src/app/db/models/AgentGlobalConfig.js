import { randomUUID } from 'node:crypto';
import { DbManager } from '../DbManager.js';
import { AgentConfigSetting } from './AgentConfigSetting.js';
import { CoreAgentGlobalConfig } from '../../../core/db/models/CoreAgentGlobalConfig.js';

export class AgentGlobalConfig extends CoreAgentGlobalConfig
{
  constructor(connectionUid = null)
  {
    super(connectionUid);
    delete this._fields.description;
  }

  #setJsonValue(value)
  {
    this.value = value === undefined ? { toPostgres: () => null, toJSON: () => null } : JSON.stringify(value);
  }

  async describe(key, description)
  {
    await this.#store(key, description, undefined, true);
  }

  async setValue(key, value)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const config = new AgentGlobalConfig(connectionUid);
      await config.search('key = $1 FOR UPDATE', [key]);
      const exists = await config.next();
      if (exists)
      {
        config.#setJsonValue(value);
        await config.save();
      }
      await transaction.commit();
      return exists;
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

  async set(key, description, value)
  {
    await this.#store(key, description, value, false);
  }

  async #store(key, description, value, descriptionOnly)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      await new AgentConfigSetting(connectionUid).ensure(key, description, true);
      const config = new AgentGlobalConfig(connectionUid);
      await config.search('key = $1 FOR UPDATE', [key]);
      const exists = await config.next();
      if (!exists || !descriptionOnly)
      {
        config.key = key;
        config.#setJsonValue(value);
        await config.save(!exists);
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

  async remove(key)
  {
    const config = new AgentGlobalConfig(randomUUID());
    try
    {
      await config.search('key = $1', [key]);
      if (await config.next()) await config.delete();
    }
    finally
    {
      config.close();
    }
  }
}
