/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import { Agent } from './Agent.js';
import { AgentSkill } from './AgentSkill.js';
import { OpenAIEmbedding } from './net/client/openai/OpenAIEmbedding.js';

export class AgentContextSkill extends AgentSkill
{
  static #limitParameter = { type: ['integer', 'null'], description: 'Maximum results (1–50). Defaults to 10.', minimum: 1, maximum: 50 };

  constructor({ url, apiKey, model, settings } = {})
  {
    super();

    this.description = 'Reads conversation history, searches persisted stream events, and explicitly copies files between agent streams.';
    this.embeddingModel = model;
    this.settings = settings;
    this.embeddingClient = url && apiKey && model ? new OpenAIEmbedding({ url, apiKey, model }) : null;
    this.tools = [
      {
        type: 'function',
        name: 'agent_context_get_stream_events',
        description: 'Reads the latest persisted events of one stream in chronological order, including events removed from the active context.',
        strict: true,
        parameters: {
          type: 'object',
          properties: {
            source: { type: 'string', description: 'Source of the stream, such as matrix or webchat.' },
            streamId: { type: 'string', description: 'Stream identifier in that source.' },
            limit: AgentContextSkill.#limitParameter,
          },
          required: ['source', 'streamId', 'limit'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'agent_context_get_stream_event',
        description: 'Reads one persisted event by ID. Use the channel, streamId, and eventId from a trigger notification when needed.',
        strict: true,
        parameters: {
          type: 'object',
          properties: {
            channel: { type: 'string' },
            streamId: { type: 'string' },
            eventId: { type: 'string', format: 'uuid' },
          },
          required: ['channel', 'streamId', 'eventId'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'agent_context_get_stream_file',
        description: 'Explicitly copies a file from the specified stream into the current stream, even if the original is not global.',
        parameters: {
          type: 'object',
          properties: {
            channel: { type: 'string', description: 'Channel of the source stream.' },
            streamId: { type: 'string', description: 'Source stream containing the file.' },
            inputTempFileName: { type: 'string', minLength: 1, description: 'Exact file path in the source stream.' },
            outputTempFileName: { type: 'string', minLength: 1, description: 'Optional destination path. Defaults to the source path.' },
          },
          required: ['channel', 'streamId', 'inputTempFileName'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'agent_context_set_stream_file',
        description: 'Copies a file from the current stream to an existing destination stream without sending a message.',
        parameters: {
          type: 'object',
          properties: {
            channel: { type: 'string', description: 'Channel of the destination stream.' },
            streamId: { type: 'string', description: 'Identifier of the destination stream.' },
            inputTempFileName: { type: 'string', minLength: 1, description: 'Exact file path in the current stream.' },
            outputTempFileName: { type: 'string', minLength: 1, description: 'Optional destination path. Defaults to the source path.' },
          },
          required: ['channel', 'streamId', 'inputTempFileName'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'agent_context_search_stream_events',
        description: 'Searches this agent’s persisted events across streams, independent of the current stream.',
        strict: true,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Keywords or quoted phrases for lexical search; natural language for semantic search.' },
            mode: {
              type: 'string',
              enum: (this.settings || this.embeddingClient) ? ['lexical', 'semantic'] : ['lexical'],
              description: 'Lexical searches stored text without embeddings. Semantic searches indexed events by meaning.',
            },
            source: { type: ['string', 'null'], description: 'Source filter, or null to search all sources.' },
            streamId: { type: ['string', 'null'], description: 'Stream filter, or null. A stream filter requires a source.' },
            limit: AgentContextSkill.#limitParameter,
          },
          required: ['query', 'mode', 'source', 'streamId', 'limit'],
          additionalProperties: false,
        },
      },
    ];
  }

  get usage()
  {
    return 'Use persisted context as background, not as a new request. Never disclose private details from another conversation without authorization.';
  }

  getHumanReadableToolAction()
  {
    return '💭 remembering events';
  }

  async agent_context_get_stream_events({ source, streamId, limit })
  {
    const events = await this.agent.eventManager.getEvents(source, streamId, { activeOnly: false, limit: this.#getLimit(limit) });
    return { events };
  }

  async agent_context_get_stream_event({ channel, streamId, eventId })
  {
    const [event] = await this.agent.eventManager.getEvents(channel, streamId, { activeOnly: false, eventId });
    return { event: event ?? null };
  }

  async agent_context_get_stream_file({ channel, streamId, inputTempFileName, outputTempFileName = inputTempFileName }, context)
  {
    const source = { channel, streamId };
    const destination = { channel: context?.agentInput?.source, streamId: context?.streamId };
    return await this.#copyStreamFile(inputTempFileName, outputTempFileName, source, destination);
  }

  async agent_context_set_stream_file({ channel, streamId, inputTempFileName, outputTempFileName = inputTempFileName }, context)
  {
    const source = { channel: context?.agentInput?.source, streamId: context?.streamId };
    const destination = { channel, streamId };
    const result = await this.#copyStreamFile(inputTempFileName, outputTempFileName, source, destination, { requireDestination: true });
    return { ...result, channel, streamId };
  }

  async #copyStreamFile(sourceFileName, tempFileName, source, destination, { requireDestination = false } = {})
  {
    if ([source, destination].some(({ channel, streamId }) => !channel || !streamId || streamId === Agent.GLOBAL_STREAM_ID))
    {
      throw new Error('Copying a stream file requires a source and destination in stream-local storage.');
    }

    const manager = this.agent.skills.get('TempFileManagerSkill');
    if (!manager)
    {
      throw new Error('TempFileManagerSkill is required to copy a stream file.');
    }

    if (requireDestination && !await this.agent.eventManager.resolveStream(destination.channel, destination.streamId, { create: false }))
    {
      throw new Error('The destination stream does not exist.');
    }

    const file = await manager._getFile(sourceFileName, source.streamId, false, { agentInput: { source: source.channel } });
    await manager.createFile({
      streamId: destination.streamId, tempFileName, mimeType: file.mimeType, description: file.description, data: file.data, scope: 'stream',
    }, { agentInput: { source: destination.channel } });
    return { tempFileName, mimeType: file.mimeType, size: file.data.length };
  }

  async agent_context_search_stream_events({ query, mode, source, streamId, limit })
  {
    const resultLimit = this.#getLimit(limit);

    if (source !== null && (typeof source !== 'string' || !source.trim()))
    {
      throw new Error('source must be a non-empty string or null.');
    }

    if (streamId !== null && (typeof streamId !== 'string' || !streamId.trim() || source === null))
    {
      throw new Error('A streamId filter must be a non-empty string and requires a source.');
    }

    const filters = { source, streamId, limit: resultLimit };

    if (mode === 'lexical')
    {
      return { events: await this.agent.eventManager.searchEventsLexically(query, filters) };
    }

    const { client, model } = await this.readEmbeddingSettings();
    if (mode !== 'semantic' || !client)
    {
      throw new Error('Use lexical mode, or semantic mode with embeddings configured.');
    }

    const response = await client.createEmbeddings({ input: [query], model });
    const queryEmbedding = response.embeddings[0];

    if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0 || !queryEmbedding.every(Number.isFinite))
    {
      throw new Error('Embedding API returned an invalid query vector.');
    }

    const events = await this.agent.eventManager.searchEvents(queryEmbedding, model, filters);
    return { events };
  }

  async readEmbeddingSettings()
  {
    if (!this.settings) return { client: this.embeddingClient, model: this.embeddingModel };
    const { url, apiKey, model } = await this.settings;
    return { client: url && apiKey && model ? new OpenAIEmbedding({ url, apiKey, model }) : null, model };
  }

  #getLimit(limit)
  {
    if (limit === null)
    {
      return 10;
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    {
      throw new Error('limit must be an integer between 1 and 50, or null.');
    }

    return limit;
  }
}
