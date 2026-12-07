/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { CoreAgentEventTrigger } from '../../../core/db/models/CoreAgentEventTrigger.js';

export class AgentEventTrigger extends CoreAgentEventTrigger
{
  toEntry()
  {
    const { id, sourceStreamUuid, watchedStreamUuid, eventType, filters, description, wakeUp, expiresAt, createdAt } = this;
    return { id, sourceStreamUuid, watchedStreamUuid, eventType, filters, description, wakeUp, expiresAt, createdAt };
  }

  static async list(agentUuid)
  {
    return await this.#search('agent_uuid = $1', [agentUuid]);
  }

  static async matching(agentUuid, streamUuid, eventType, now)
  {
    return await this.#search('agent_uuid = $1 AND watched_stream_uuid = $2 AND event_type = $3 AND (expires_at IS NULL OR expires_at > $4)',
      [agentUuid, streamUuid, eventType, now]);
  }

  static async listActiveForStream(agentUuid, streamUuid, now)
  {
    return await this.#search(
      'agent_uuid = $1 AND (source_stream_uuid = $2 OR watched_stream_uuid = $2) AND (expires_at IS NULL OR expires_at > $3)',
      [agentUuid, streamUuid, now]);
  }

  static async deleteOwned(agentUuid, id)
  {
    const trigger = new AgentEventTrigger();
    try
    {
      await trigger.search('agent_uuid = $1 AND id = $2', [agentUuid, id], { limit: 1 });
      return await trigger.next() && await trigger.delete();
    }
    finally
    {
      if (trigger._searchConnector) trigger.close();
    }
  }

  static async #search(filter, params)
  {
    const trigger = new AgentEventTrigger();
    try
    {
      await trigger.search(filter, params, { order: 'created_at, id' });
      const entries = [];
      while (await trigger.next()) entries.push(trigger.toEntry());
      return entries;
    }
    finally
    {
      if (trigger._searchConnector) trigger.close();
    }
  }
}
