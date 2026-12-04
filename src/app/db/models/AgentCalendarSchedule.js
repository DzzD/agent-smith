/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { randomUUID } from 'node:crypto';
import { CoreAgentCalendarSchedule } from '../../../core/db/models/CoreAgentCalendarSchedule.js';

export class AgentCalendarSchedule extends CoreAgentCalendarSchedule
{
  toEntry()
  {
    const { id, instructions, replyTo, schedule, nextAt, remaining, running } = this;
    return { id, instructions, replyTo, schedule, nextAt, remaining, running };
  }

  static async #search(agentUuid, filter, params)
  {
    const entry = new AgentCalendarSchedule(randomUUID());
    try
    {
      await entry.search(filter, [agentUuid, ...params], { order: 'next_at, id' });
      const entries = [];
      while (await entry.next()) entries.push(entry.toEntry());
      return entries;
    }
    finally
    {
      if (entry._searchConnector) entry.close();
    }
  }

  static async list(agentUuid)
  {
    return await this.#search(agentUuid, 'agent_uuid = $1', []);
  }

  static async due(agentUuid, now)
  {
    return await this.#search(agentUuid, 'agent_uuid = $1 AND next_at <= $2 AND NOT running', [now]);
  }

  static async find(agentUuid, id)
  {
    const entry = new AgentCalendarSchedule();
    try
    {
      await entry.search('agent_uuid = $1 AND id = $2', [agentUuid, id], { limit: 1 });
      return await entry.next() ? entry : null;
    }
    finally
    {
      if (entry._searchConnector) entry.close();
    }
  }
}
