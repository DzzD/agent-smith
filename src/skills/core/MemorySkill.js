/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import { AgentSkill } from '../../AgentSkill.js';
import { AgentMemory } from '../../app/db/models/AgentMemory.js';
import { AgentMemoryFile } from '../../app/db/models/AgentMemoryFile.js';
import { OpenAIEmbedding } from '../../net/client/openai/OpenAIEmbedding.js';

export class MemorySkill extends AgentSkill
{
  constructor({ url, apiKey, model, minimumScore = 0.45, settings })
  {
    super();

    if (!settings && !model)
    {
      throw new Error('MemorySkill requires an embedding model.');
    }

    this.embeddingModel = model;
    this.minimumScore = minimumScore;
    this.settings = settings;
    this.openAIClient = settings ? null : new OpenAIEmbedding({ url, apiKey, model });
    this.description = 'Stores and retrieves durable semantic memories shared across all streams of the current agent.';

    this.tools = [
      {
        type: 'function',
        name: 'memory_remember',
        description: 'Searches durable memories across all streams of the current agent by meaning, keywords, or both.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Natural language for semantic search; keywords or quoted phrases for lexical or hybrid search.',
            },
            mode: { type: 'string', enum: ['semantic', 'lexical', 'hybrid'], description: 'Defaults to semantic.' },
            limit: {
              type: 'integer',
              minimum: 1,
              description: 'Maximum number of compatible memory candidates to return. Defaults to 10.',
            },
          },
          required: ['query'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'memory_get',
        description: 'Reads a durable memory and its attachment metadata by UUID, including automatically recalled memories.',
        parameters: {
          type: 'object',
          properties: { memoryUid: { type: 'string', format: 'uuid', description: 'UUID of a memory belonging to the current agent.' } },
          required: ['memoryUid'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'memory_forget',
        description: 'Permanently deletes a durable memory and its stored attachments by UUID. Does not erase conversation history.',
        parameters: {
          type: 'object',
          properties: { memoryUid: { type: 'string', format: 'uuid', description: 'UUID of a memory belonging to the current agent.' } },
          required: ['memoryUid'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'memory_memorize',
        description: 'Queues a durable memory shared across the current agent streams. A queued request is not yet persisted.',
        parameters: {
          type: 'object',
          properties: {
            key: {
              type: 'string',
              description: 'Suggested title naming the subject and context.',
            },
            value: {
              type: 'string',
              description: 'Complete durable information that remains understandable without the original conversation. Never rely on a temporary file name; attach every related temporary file with tempFileNames.',
            },
            replaceMemoryUids: {
              type: 'array',
              items: {
                type: 'string',
              },
              description: 'Memory UIDs from any stream of this agent to replace atomically. Omit or use an empty array to create a distinct memory.',
            },
            tempFileNames: {
              type: 'array',
              items: {
                type: 'string',
              },
              description: 'Every temporary file related to or required by this memory. These files are copied into permanent memory storage because temporary file names may later become unavailable.',
            },
          },
          required: ['key', 'value'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'memory_file_download',
        description: 'Downloads a file from a memory of this agent into the current stream temporary files, regardless of the originating stream.',
        parameters: {
          type: 'object',
          properties: {
            memoryFileUid: {
              type: 'string',
              description: 'UUID of the memory file returned by memory_remember or memory_get.',
            },
            tempFileName: {
              type: 'string',
              description: 'Optional destination temp file name. Defaults to memory/<memoryUid>/<memoryFileUid>/<originalName>.',
            },
          },
          required: ['memoryFileUid'],
          additionalProperties: false,
        },
      },
    ];
  }

  getTools(streamId)
  {
    return this.agent?.getInputByStreamId(streamId)?.source === 'task' ? [] : super.getTools(streamId);
  }

  buildSkillNode(options = {})
  {
    return this.getTools(options.streamId).length ? super.buildSkillNode(options) : '';
  }

  async execute(toolName, args, context)
  {
    if (context?.agentInput?.source === 'task') throw new Error('Memory tools are unavailable in delegated tasks.');
    return await super.execute(toolName, args, context);
  }

  get usage()
  {
    return `
      Automatic recall provides suggestions for the current stream in <long_term_index>. Entries contain a UUID, a description, and, when available, a pertinence attribute containing the semantic cosine similarity.
      When an indexed memory is relevant, prefer memory_get with its UUID over another search. It returns the complete content and file metadata.

      Use memory_remember to explicitly search for memories not already identified by UUID. Use hybrid mode when both meaning and keyword matches matter.
      When semantic search returns no result, try lexical mode or broader semantic wording.
      Keep the subject and distinguishing terms in each reformulation. Do not retry indefinitely and do not treat an unrelated result as a match.

      Use memory_memorize when the user explicitly asks you to remember something.
      A queued response means preparation and storage are pending. Do not claim that the memory or its attachments are already stored.

      Temporary files are not durable and may later become unavailable. Never memorize a temporary file name as if it were a durable reference.
      When a memory relates to, mentions, depends on, describes, or was produced from temporary files, you must attach every required file with tempFileNames.
      Store the durable information in value and attach the actual files; do not store only their names or paths.
      Attached files are copied into permanent memory storage and remain available independently of the temporary files.
      memory_remember and memory_get return attachment metadata; use memory_file_download with memoryFileUid to obtain a temporary copy.

      When the user requests a replacement, identify the obsolete memories with memory_remember and pass their UIDs in replaceMemoryUids.
      Use memory_forget only when the user explicitly asks to delete a durable memory. Identify the intended UUID first; ask for clarification if ambiguous.
      Deleting a memory does not delete conversation history, short- or medium-term facts, or copies of its files outside memory.

      Memories and attachments belong to this agent and are not available in delegated tasks.
      The originating stream is kept as provenance in streamUuid; older memories may have no recorded origin.

      Prefer several focused memories over one memory containing unrelated subjects.
      Each memory should represent one stable subject that can be searched or replaced independently.

      Do not combine personal preferences, watched items, future plans, platform availability, and unrelated contextual details into a single memory merely because they appeared in the same conversation.

      Use key as a suggested title that explicitly names the subject and context.

      The value must contain the complete durable information and remain understandable without the original conversation.
      It must not depend on temporary file names. Any file required to use or understand the memory must be attached with tempFileNames.

      Do not memorize transient details, raw conversation excerpts, temporary task state, or information that is already obvious from the current source files.
    `;
  }

  getHumanReadableToolAction(toolName, args = {})
  {
    if (toolName === 'memory_remember')
    {
      return `remembering ${String(args.query).slice(0, 80)}`;
    }

    if (toolName === 'memory_memorize')
    {
      return `memorizing ${String(args.key).slice(0, 80)}`;
    }

    return super.getHumanReadableToolAction(toolName, args);
  }

  async memory_remember({ query, limit = 10, mode = 'semantic' })
  {
    if (!Number.isInteger(limit) || limit < 1)
    {
      throw new Error('limit must be an integer greater than or equal to 1.');
    }

    if (!['semantic', 'lexical', 'hybrid'].includes(mode)) throw new Error('mode must be semantic, lexical, or hybrid.');

    const search = { agentUuid: this.agent.eventManager.agentUuid, mode, limit };
    if (mode !== 'semantic') search.query = query;
    if (mode !== 'lexical')
    {
      const { client, model, minimumScore } = await this.readEmbeddingSettings();
      const { embeddings: [embedding] } = await client.createEmbeddings({ input: [query], model });
      Object.assign(search, { embedding, embeddingModel: model, minimumScore });
    }
    const results = [];

    for await (const result of AgentMemory.searchMemories(search))
    {
      if (results.length > 0 && JSON.stringify([...results, result]).length > this.agent.inlineToolMaxSize)
      {
        break;
      }

      results.push(result);
    }

    return results;
  }

  async memory_get({ memoryUid })
  {
    const memory = await AgentMemory.getForAgent(this.agent.eventManager.agentUuid, memoryUid);
    if (!memory) throw new Error('Memory not found for the current agent.');
    return memory;
  }

  async memory_forget({ memoryUid })
  {
    return await this.agent.memoryEngine.forgetLongTermMemory(memoryUid);
  }

  async memory_memorize({ key, value, replaceMemoryUids = [], tempFileNames = [] }, context = {})
  {
    if (!replaceMemoryUids.every((memoryUid) => typeof memoryUid === 'string') || new Set(replaceMemoryUids).size !== replaceMemoryUids.length)
    {
      throw new Error('replaceMemoryUids must contain distinct memory UID strings.');
    }

    if (!tempFileNames.every((tempFileName) => typeof tempFileName === 'string') || new Set(tempFileNames).size !== tempFileNames.length)
    {
      throw new Error('tempFileNames must contain distinct temp file name strings.');
    }

    const stream = await this.agent.eventManager.resolveStream(context.agentInput.source, context.streamId, { create: false });

    if (!stream)
    {
      throw new Error('The current stream does not exist.');
    }

    const tempFileManager = this.agent.skills.get('TempFileManagerSkill');
    const files = [];

    if (tempFileNames.length > 0 && !tempFileManager)
    {
      throw new Error('Memory file attachments require TempFileManagerSkill.');
    }

    for (const tempFileName of tempFileNames)
    {
      files.push(await tempFileManager._getFile(tempFileName, context.streamId, true, context));
    }

    return this.agent.memoryEngine.enqueueLongTermMemory({
      streamUuid: stream.uuid, title: key, content: value, replaceMemoryUids, files,
      embeddingClient: (await this.readEmbeddingSettings()).client,
    });
  }

  async readEmbeddingSettings()
  {
    if (!this.settings)
    {
      return { client: this.openAIClient, model: this.embeddingModel, minimumScore: this.minimumScore };
    }

    const { url, apiKey, model, minimumScore = this.minimumScore } = await this.settings;
    if (!model) throw new Error('MemorySkill requires an embedding model.');
    return { client: new OpenAIEmbedding({ url, apiKey, model }), model, minimumScore };
  }

  async memory_file_download({ memoryFileUid, tempFileName = null }, context = {})
  {
    const memoryFile = await AgentMemoryFile.getForAgent(this.agent.eventManager.agentUuid, memoryFileUid);
    const destination = tempFileName ?? `memory/${memoryFile.memoryUuid}/${memoryFile.uuid}/${memoryFile.name}`;
    const tempFileManager = this.agent.skills.get('TempFileManagerSkill');

    if (!tempFileManager)
    {
      throw new Error('memory_file_download requires TempFileManagerSkill.');
    }

    await tempFileManager.createFile({
      streamId: context.streamId,
      tempFileName: destination,
      mimeType: memoryFile.mimeType,
      description: memoryFile.description,
      owner: 'memory',
      permanent: false,
      data: memoryFile.data,
    }, context);

    return {
      success: true,
      message: `Memory file is available in ${destination}.`,
      memoryFileUid: memoryFile.uuid,
      tempFileName: destination,
      mimeType: memoryFile.mimeType,
      size: memoryFile.data.length,
    };
  }
}
