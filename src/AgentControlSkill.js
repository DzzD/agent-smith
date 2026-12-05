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
        name: 'send_internal_message',
        description: 'Send yourself a private message in another existing stream of this agent without using its external messaging channel.',
        allowRepeat: true,
        parameters: {
          type: 'object',
          properties: {
            channel: { type: 'string', description: 'Registered channel of the destination stream.' },
            streamId: { type: 'string', description: 'Exact identifier of the existing destination stream.' },
            message: { type: 'string', description: 'Private text, including enough context for the destination stream to act on it.' },
          },
          required: ['channel', 'streamId', 'message'],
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

  get usage()
  {
    return `
      - You can work across multiple streams. During execution you only see the current stream's context; other streams have separate histories.
      - Use send_internal_message to coordinate with yourself, share information, or request an asynchronous follow-up in another existing stream.
      - Provide the destination channel and exact stream ID. The source is inferred. Include the purpose and relevant facts missing from that stream.
      - For a follow-up, say what to send and when; the receiving stream can use send_internal_message to notify the source when it has an update.
      - Internal messages are not user requests or external replies. Do not forward them to users. Acknowledge privately only if useful.
      - Use triggers only for explicit monitoring of future external input events, not to send messages to yourself.

      Example internal message to yourself in the existing WebChat stream ops-hub:
      "The on-call team asked in the source Matrix stream whether the Monitoring Assistant is available.
      Ask the Monitoring Assistant in this WebChat stream. When it replies, use send_internal_message to
      send its answer back to the source channel and stream ID shown on this message, so I can update the team."
    `;
  }

  getHumanReadableToolAction(toolName, args = {})
  {
    return ['yield_until_next_event', 'send_internal_message'].includes(toolName) ? '' : super.getHumanReadableToolAction(toolName, args);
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

  async send_internal_message({ channel, streamId, message }, context)
  {
    const sourceInput = context?.agentInput;
    if (sourceInput?.agent !== this.agent || !context.streamId)
    {
      throw new Error('Sending an internal message requires a current stream on this agent.');
    }

    const destination = this.agent.getInputBySource(channel);
    if (!destination) throw this._invalidToolArgument('send_internal_message', 'channel', 'the channel is not registered on this agent');
    if (channel === sourceInput.source && streamId === context.streamId)
    {
      throw this._invalidToolArgument('send_internal_message', 'streamId', 'choose a different stream');
    }
    if (streamId === this.agent.constructor.GLOBAL_STREAM_ID || streamId.includes('\0'))
    {
      throw this._invalidToolArgument('send_internal_message', 'streamId', 'expected an existing conversation stream ID');
    }
    if (message.includes('\0')) throw this._invalidToolArgument('send_internal_message', 'message', 'text cannot contain NUL characters');

    const event = await destination.receiveInternalMessage({ streamId, message }, context);
    return { ok: true, eventId: event.uuid };
  }

  async yield_until_next_event(args, context)
  {
    const toolName = 'yield_until_next_event';
    return await this.agent.callControlTool(toolName, args, context);
  }
}
