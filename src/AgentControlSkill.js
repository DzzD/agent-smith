/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import { AgentSkill } from './AgentSkill.js';

export class AgentControlSkill extends AgentSkill
{
  constructor()
  {
    super();

    this.tools = [
      {
        type: 'function',
        name: 'agent_get_current_time',
        description: 'Returns the current system time in UTC and in the requested IANA time zone, or the agent’s default time zone if omitted.',
        parameters: {
          type: 'object',
          properties: { timeZone: { type: 'string', description: 'IANA time zone, e.g. Europe/Paris.' } },
          required: [],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'yield_until_next_event',
        description: `
Call this tool to stop the current task and wait for the next input event.
Do not call it while additional tool calls are still required to complete the current task.
Never call it immediately after sending a progress message or announcing an action that still needs to be performed.
When no useful action remains, call this tool instead of calling another tool or sending a useless, redundant, or repetitive message.
`        ,
        parameters: {
          type: 'object',
          properties: {
            result: { type: 'string', description: 'Final result for the parent when running a delegated task.' },
            files: { type: 'array', items: { type: 'string' }, maxItems: 8, description: 'Delegated task files to copy to the parent.' },
          },
          required: [],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'agent_communication_list_sources',
        description: 'Lists the communication inputs registered on this agent, including sources with no message history.',
        strict: true,
        parameters: {
          type: 'object',
          properties: {},
          required: [],
          additionalProperties: false,
        },
      },
    ];
  }

  getHumanReadableToolAction(toolName, args = {})
  {
    return toolName === 'yield_until_next_event' ? '' : super.getHumanReadableToolAction(toolName, args);
  }

  async agent_get_current_time({ timeZone } = {})
  {
    const now = new Date();
    let formatter;
    try
    {
      formatter = new Intl.DateTimeFormat('fr-FR', {
        timeZone: timeZone ?? this.agent.timeZone,
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23', timeZoneName: 'longOffset',
      });
    }
    catch (error)
    {
      if (error instanceof RangeError) throw new Error('Provide a valid IANA time zone, e.g. Europe/Paris.');
      throw error;
    }

    const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
    const offset = parts.timeZoneName.replace(/^UTC/, '') || '+00:00';
    return {
      utc: now.toISOString(),
      local: `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offset}`,
      timeZone: formatter.resolvedOptions().timeZone,
    };
  }

  async agent_communication_list_sources()
  {
    return { sources: [...new Set(this.agent.inputs.map(({ source }) => source))] };
  }

  async yield_until_next_event(args, context)
  {
    const toolName = 'yield_until_next_event';
    return await this.agent.callControlTool(toolName, args, context);
  }
}
