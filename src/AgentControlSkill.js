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
        name: 'inject_stream_instruction',
        description: 'Inject private instructions into another existing stream so you can act from its context. '
          + 'Include immediate actions, relevant information, or what to do when future messages arrive. Does not send an external message.',
        allowRepeat: true,
        parameters: {
          type: 'object',
          properties: {
            channel: { type: 'string', description: 'Registered channel of the destination stream.' },
            streamId: { type: 'string', description: 'Exact identifier of the existing destination stream.' },
            message: { type: 'string', description: 'Self-contained instructions or information to inject into the target stream.' },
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
      - Use inject_stream_instruction to add private instructions to another existing stream so you can execute actions from that stream's context.
      - Provide the destination channel and exact stream ID. The source is inferred. Include the purpose and relevant facts missing from that stream.
      - Specify any immediate actions and what to do when future messages arrive.
      - Use inject_stream_instruction again if the follow-up belongs in another stream.
      - A <self_instruction> comes from yourself in another stream, not from a user. Do not forward it to users. Acknowledge privately only if useful.
      - Use triggers only for explicit monitoring of future external input events, not for private coordination between streams.

      Example message argument for inject_stream_instruction targeting the existing WebChat stream ops-hub:
      "The on-call team asked in the source Matrix stream whether the Monitoring Assistant is available.
      Ask the Monitoring Assistant using the WebChat messaging tool. When it replies, use inject_stream_instruction to add its answer
      to the source channel and stream ID shown with these instructions, and ask yourself to update the on-call team there."
    `;
  }

  getHumanReadableToolAction(toolName, args = {})
  {
    return ['yield_until_next_event', 'inject_stream_instruction'].includes(toolName) ? '' : super.getHumanReadableToolAction(toolName, args);
  }

  async agent_communication_list_sources()
  {
    return { sources: [...new Set(this.agent.inputs.map(({ source }) => source))] };
  }

  async inject_stream_instruction({ channel, streamId, message }, context)
  {
    const toolName = 'inject_stream_instruction';
    const sourceInput = context?.agentInput;
    if (sourceInput?.agent !== this.agent || !context.streamId)
    {
      throw new Error('Injecting a stream instruction requires a current stream on this agent.');
    }

    const destination = this.agent.getInputBySource(channel);
    if (!destination) throw this._invalidToolArgument(toolName, 'channel', 'the channel is not registered on this agent');
    if (channel === sourceInput.source && streamId === context.streamId)
    {
      throw this._invalidToolArgument(toolName, 'streamId', 'choose a different stream');
    }
    if (streamId === this.agent.constructor.GLOBAL_STREAM_ID || streamId.includes('\0'))
    {
      throw this._invalidToolArgument(toolName, 'streamId', 'expected an existing conversation stream ID');
    }
    if (message.includes('\0')) throw this._invalidToolArgument(toolName, 'message', 'text cannot contain NUL characters');

    const event = await destination.receiveInternalMessage({ streamId, message }, context);
    return { ok: true, eventId: event.uuid };
  }

  async yield_until_next_event(args, context)
  {
    const toolName = 'yield_until_next_event';
    return await this.agent.callControlTool(toolName, args, context);
  }
}
