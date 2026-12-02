/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { randomUUID } from 'node:crypto';
import { CoreAgentStreamChromeUser } from '../../../core/db/models/CoreAgentStreamChromeUser.js';
import { DbManager } from '../DbManager.js';
import { DbQueryChromeChats } from '../queries/DbQueryChromeChats.js';
import { AgentChannel } from './AgentChannel.js';
import { AgentEvent } from './AgentEvent.js';
import { AgentFile } from './AgentFile.js';
import { AgentMemory } from './AgentMemory.js';
import { AgentStream } from './AgentStream.js';

export class AgentStreamChromeUser extends CoreAgentStreamChromeUser
{
  static async chats(account)
  {
    const query = new DbQueryChromeChats();
    try
    {
      await query.search('chrome_user_uuid = $1', [account.uuid], { order: 'updated_at DESC' });
      const chats = [];
      while (await query.next())
      {
        const title = query.owner.title ?? `Chat #${query.getFieldValue('chat_number')}`;
        chats.push({ id: query.stream.streamId, updatedAt: query.getFieldValue('updated_at'), title });
      }
      return { chats };
    }
    finally
    {
      query.close();
    }
  }

  static async owns(account, streamId)
  {
    const query = new DbQueryChromeChats();
    try
    {
      await query.search('chrome_user_uuid = $1 AND stream_id = $2', [account.uuid, streamId], { limit: 1 });
      return await query.next() ? query.stream : null;
    }
    finally
    {
      query.close();
    }
  }

  static async hasOwner(agentUid, streamId)
  {
    const query = new DbQueryChromeChats();
    try
    {
      await query.search('agent_uid = $1 AND stream_id = $2', [agentUid, streamId], { limit: 1 });
      return Boolean(await query.next());
    }
    finally
    {
      query.close();
    }
  }

  static async renameChat(account, streamId, title)
  {
    const query = new DbQueryChromeChats();
    try
    {
      await query.search('chrome_user_uuid = $1 AND stream_id = $2', [account.uuid, streamId], { limit: 1 });
      if (!await query.next()) return null;
      query.owner.title = title;
      await query.owner.save();
      return { title: query.owner.title };
    }
    finally
    {
      query.close();
    }
  }

  static async createChat(account, streamId)
  {
    try
    {
      return await this.#transaction(async (connectionUid) =>
      {
        const channel = new AgentChannel(connectionUid);
        await channel.search('uid = $1', ['chrome'], { limit: 1 });
        if (!await channel.next()) return false;

        const stream = new AgentStream(connectionUid);
        stream.agentUuid = account.agentUuid;
        stream.channelUuid = channel.uuid;
        stream.streamId = streamId;
        await stream.save();

        const owner = new AgentStreamChromeUser(connectionUid);
        owner.streamUuid = stream.uuid;
        owner.agentUuid = account.agentUuid;
        owner.chromeUserUuid = account.uuid;
        return owner.save(true);
      });
    }
    catch (error)
    {
      if (error.originalError?.constraint === 'stream_agent_uuid_channel_uuid_stream_id_key') return false;
      throw error;
    }
  }

  static async deleteChat(account, streamId)
  {
    return this.#transaction(async (connectionUid) =>
    {
      const query = new DbQueryChromeChats(connectionUid);
      await query.search('chrome_user_uuid = $1 AND stream_id = $2', [account.uuid, streamId], { limit: 1 });
      if (!await query.next()) return false;

      const stream = new AgentStream(connectionUid);
      await stream.search('uuid = $1 FOR UPDATE', [query.stream.uuid]);
      if (!await stream.next()) return false;
      await this.#deleteRows(new AgentFile(connectionUid),
        'stream_uuid = $1 OR event_uuid IN (SELECT uuid FROM event WHERE stream_uuid = $1)', stream.uuid);
      await this.#deleteRows(new AgentMemory(connectionUid), 'stream_uuid = $1', stream.uuid);
      await this.#deleteRows(new AgentEvent(connectionUid), 'stream_uuid = $1', stream.uuid);
      return stream.delete();
    });
  }

  static async #deleteRows(model, filter, streamUuid)
  {
    await model.search(filter, [streamUuid]);
    while (await model.next())
    {
      await model.delete();
    }
  }

  static async #transaction(operation)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector('agent_smith', connectionUid);
    try
    {
      await transaction.beginTransaction();
      let result;
      try
      {
        result = await operation(connectionUid);
      }
      catch (error)
      {
        await transaction.rollback();
        throw error;
      }
      if (result) await transaction.commit();
      else await transaction.rollback();
      return result;
    }
    finally
    {
      transaction.close();
    }
  }
}
