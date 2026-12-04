/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { randomUUID } from 'node:crypto';
import { CoreAgentStreamBrowserExtensionUser } from '../../../core/db/models/CoreAgentStreamBrowserExtensionUser.js';
import { DbManager } from '../DbManager.js';
import { DbQueryBrowserExtensionChats } from '../queries/DbQueryBrowserExtensionChats.js';
import { AgentChannel } from './AgentChannel.js';
import { AgentStream } from './AgentStream.js';

export class AgentStreamBrowserExtensionUser extends CoreAgentStreamBrowserExtensionUser
{
  static async chats(account)
  {
    const query = new DbQueryBrowserExtensionChats();
    try
    {
      await query.search('agent_account_uuid = $1', [account.uuid], { order: 'updated_at DESC' });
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

  static async listAgentStreams(agentUid)
  {
    const query = new DbQueryBrowserExtensionChats();
    try
    {
      await query.search('agent_uid = $1 AND owner_revoked_at IS NULL', [agentUid], { order: 'updated_at DESC, stream_id ASC' });
      const streams = [];
      while (await query.next())
      {
        const title = query.owner.title ?? `Chat #${query.getFieldValue('chat_number')}`;
        streams.push({ streamId: query.stream.streamId, label: title });
      }
      return streams;
    }
    finally
    {
      query.close();
    }
  }

  static async owns(account, streamId)
  {
    const query = new DbQueryBrowserExtensionChats();
    try
    {
      await query.search('agent_account_uuid = $1 AND stream_id = $2', [account.uuid, streamId], { limit: 1 });
      return await query.next() ? query.stream : null;
    }
    finally
    {
      query.close();
    }
  }

  static async listStreamUsers(agentUid, streamId)
  {
    const query = new DbQueryBrowserExtensionChats();
    try
    {
      await query.search('agent_uid = $1 AND stream_id = $2 AND owner_revoked_at IS NULL', [agentUid, streamId], { limit: 1 });
      return await query.next() ? [{ userId: query.owner.agentAccountUuid, name: query.getFieldValue('owner_name') }] : [];
    }
    finally
    {
      query.close();
    }
  }

  static async hasOwner(agentUid, streamId)
  {
    const query = new DbQueryBrowserExtensionChats();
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
    const query = new DbQueryBrowserExtensionChats();
    try
    {
      await query.search('agent_account_uuid = $1 AND stream_id = $2', [account.uuid, streamId], { limit: 1 });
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
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector('agent_smith', connectionUid);
    const channel = new AgentChannel(connectionUid);
    try
    {
      await transaction.beginTransaction();
      let created = false;
      try
      {
        await channel.search('uid = $1', ['browser_extension'], { limit: 1 });
        if (await channel.next())
        {
          const stream = new AgentStream(connectionUid);
          stream.agentUuid = account.agentUuid;
          stream.channelUuid = channel.uuid;
          stream.streamId = streamId;
          if (await stream.save())
          {
            const owner = new AgentStreamBrowserExtensionUser(connectionUid);
            owner.streamUuid = stream.uuid;
            owner.agentUuid = account.agentUuid;
            owner.agentAccountUuid = account.uuid;
            created = await owner.save(true);
          }
        }
      }
      catch (error)
      {
        await transaction.rollback();
        if (error.originalError?.constraint === 'stream_agent_uuid_channel_uuid_stream_id_key') return false;
        throw error;
      }
      if (created) await transaction.commit();
      else await transaction.rollback();
      return created;
    }
    finally
    {
      if (channel._searchConnector) channel.close();
      transaction.close();
    }
  }

  static async deleteChat(account, streamId)
  {
    const stream = await this.owns(account, streamId);
    return stream ? await stream.delete() : false;
  }
}
