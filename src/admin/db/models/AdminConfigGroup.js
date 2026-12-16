import { randomUUID } from 'node:crypto';
import { DbManager } from '../../../app/db/DbManager.js';
import { AgentConfigGroup } from '../../../app/db/models/AgentConfigGroup.js';
import { AgentConfigSetting } from '../../../app/db/models/AgentConfigSetting.js';

export class AdminConfigGroup extends AgentConfigGroup
{
  async list()
  {
    const group = new AgentConfigGroup(randomUUID());
    try
    {
      return (await this.#ordered(group)).map(({ key, label }) => ({ key, label }));
    }
    finally
    {
      group.close();
    }
  }

  async #ordered(group)
  {
    await group.search(null, [], { order: 'display_order, key' });
    const groups = [];
    while (await group.next()) groups.push({ key: group.key, label: group.label, displayOrder: group.displayOrder });
    return groups;
  }

  async create(label)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const group = new AgentConfigGroup(connectionUid);
      await group.search(null, [], { order: 'display_order DESC', limit: 1 });
      const displayOrder = await group.next() ? group.displayOrder + 1 : 1;
      const created = new AgentConfigGroup(connectionUid);
      created.key = randomUUID();
      created.label = label;
      created.displayOrder = displayOrder;
      await created.save(true);
      await transaction.commit();
      return { key: created.key, label: created.label };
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

  async move(key, direction)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const group = new AgentConfigGroup(connectionUid);
      const groups = await this.#ordered(group);
      const index = groups.findIndex(item => item.key === key);
      if (index < 0)
      {
        await transaction.commit();
        return null;
      }
      const target = index + (direction === 'up' ? -1 : 1);
      if (target >= 0 && target < groups.length)
      {
        [groups[index], groups[target]] = [groups[target], groups[index]];
        for (const [position, item] of groups.entries())
        {
          if (item.displayOrder === position + 1) continue;
          await group.search('key = $1', [item.key]);
          if (!await group.next()) throw new Error(`Missing configuration group ${item.key}.`);
          group.displayOrder = position + 1;
          await group.save();
        }
      }
      await transaction.commit();
      return groups.map(({ key, label }) => ({ key, label }));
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

  rename(key, label)
  {
    return this.#update(key, group =>
    {
      group.label = label;
      return group.save();
    });
  }

  remove(key)
  {
    return this.#update(key, group => group.delete());
  }

  async #update(key, operation)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const group = new AgentConfigGroup(connectionUid);
      await group.search('key = $1 FOR UPDATE', [key]);
      const updated = await group.next() && await operation(group);
      await transaction.commit();
      return updated;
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

  async assign(key, groupKey)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      if (groupKey !== null)
      {
        const group = new AgentConfigGroup(connectionUid);
        await group.search('key = $1 FOR KEY SHARE', [groupKey]);
        if (!await group.next())
        {
          await transaction.commit();
          return false;
        }
      }
      const setting = new AgentConfigSetting(connectionUid);
      await setting.search('key = $1 FOR UPDATE', [key]);
      const found = await setting.next();
      if (found)
      {
        setting.groupKey = groupKey;
        await setting.save();
      }
      await transaction.commit();
      return found;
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