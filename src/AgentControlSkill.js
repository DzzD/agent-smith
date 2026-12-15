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

    this.description = 'Finishes the current turn and waits for the next input event, optionally returning a result to a parent task.';
    this.tools = [
      {
        type: 'function',
        name: 'yield_until_next_event',
        description: `
Call this tool to stop the current task and wait for the next input event.
Do not call it while additional tool calls are still required to complete the current task.
Never call it immediately after sending a progress message or announcing an action that still needs to be performed.
When no useful action remains, call this tool instead of calling another tool or sending a useless, redundant, or repetitive message.
Use empty arguments outside delegated tasks. Result and files are ignored in ordinary conversations.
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

  async agent_communication_list_sources()
  {
    return { sources: [...new Set(this.agent.inputs.filter(input => input.isAvailable?.() !== false).map(({ source }) => source))] };
  }

  async yield_until_next_event(args, context)
  {
    const toolName = 'yield_until_next_event';
    return await this.agent.callControlTool(toolName, args, context);
  }
}
