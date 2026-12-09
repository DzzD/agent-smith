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
  constructor({ url, apiKey, model, minimumScore = 0.45 })
  {
    super();

    if (!model)
    {
      throw new Error('MemorySkill requires an embedding model.');
    }

    this.embeddingModel = model;
    this.minimumScore = minimumScore;
    this.openAIClient = new OpenAIEmbedding({ url, apiKey, model });
    this.description = 'Stores and retrieves durable semantic memories shared across all streams of the current agent.';

    this.tools = [
      {
        type: 'function',
        name: 'memory_remember',
        description: 'Searches durable memories across all streams of the current agent using semantic similarity.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Semantic query describing the durable information to retrieve.',
            },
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
        name: 'memory_memorize',
        description: 'Creates a memory shared across the current agent streams and atomically replaces obsolete memories when requested.',
        parameters: {
          type: 'object',
          properties: {
            key: {
              type: 'string',
              description: 'Concise, self-contained retrieval description naming the subject and context.',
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
              description: 'UUID of the memory file returned by memory_remember.',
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

  get usage()
  {
    return `
      Use memory_memorize autonomously when durable information would likely be useful in a future conversation,
      and whenever the user explicitly asks you to remember something.

      Before calling memory_memorize, always call memory_remember with a query representing the proposed memory.

      When an explicit memory retrieval request returns no result, retry memory_remember once or twice with broader semantic wording.
      Keep the subject and distinguishing terms in each reformulation. Do not retry indefinitely and do not treat an unrelated result as a match.

      Temporary files are not durable and may later become unavailable. Never memorize a temporary file name as if it were a durable reference.
      When a memory relates to, mentions, depends on, describes, or was produced from temporary files, you must attach every required file with tempFileNames.
      Store the durable information in value and attach the actual files; do not store only their names or paths.
      Attached files are copied into permanent memory storage and remain available independently of the temporary files.
      memory_remember returns attachment metadata; use memory_file_download with memoryFileUid to obtain a temporary copy.

      Compare the returned memories:
      - Do nothing when the information is already stored accurately.
      - Replace outdated or incorrect memories.
      - Merge complementary memories when keeping them separately would create redundancy.
      - Create a new memory when the information is genuinely distinct.

      When replacing or merging memories, pass every obsolete memory UID in replaceMemoryUids.

      All memories and their attachments are accessible from any stream of this agent, never from other agents.
      The originating stream is kept as provenance in streamUuid; older memories may have no recorded origin.

      Prefer several focused memories over one memory containing unrelated subjects.
      Each memory should represent one stable subject that can be searched, replaced, or merged independently.

      Do not combine personal preferences, watched items, future plans, platform availability, and unrelated contextual details into a single memory merely because they appeared in the same conversation.

      The key is a concise retrieval description. It must:
      - be self-contained;
      - explicitly name the subject and context;
      - avoid ambiguous pronouns or references such as "it", "this" or "the project";
      - contain terms likely to appear in a future search;
      - preferably include a natural question followed by useful retrieval terms.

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

  async memory_remember({ query, limit = 10 })
  {
    if (!Number.isInteger(limit) || limit < 1)
    {
      throw new Error('limit must be an integer greater than or equal to 1.');
    }

    const response = await this.openAIClient.createEmbeddings({
      input: [query],
      model: this.embeddingModel,
    });
    const memories = AgentMemory.searchByEmbedding({
      agentUuid: this.agent.eventManager.agentUuid, embedding: response.embeddings[0],
      embeddingModel: this.embeddingModel, minimumScore: this.minimumScore, limit,
    });
    const results = [];

    for await (const result of memories)
    {
      if (results.length > 0 && JSON.stringify([...results, result]).length > this.agent.inlineToolMaxSize)
      {
        break;
      }

      results.push(result);
    }

    return results;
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

    return await this.#storeMemory({ streamUuid: stream.uuid, key, value, replaceMemoryUids, files });
  }

  async storeAutomaticMemory({ xml, text, channel, stream })
  {
    const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    const decode = value => value.replace(/&(amp|lt|gt|quot|apos);/g, (entity, name) => entities[name]);
    const value = text ?? decode(xml.slice(xml.indexOf('>') + 1, -'</fact>'.length));
    const existing = new AgentMemory();
    try
    {
      await existing.search('"agent_uuid" = $1 AND "embedding_model" = $2 AND "value" = $3',
        [this.agent.eventManager.agentUuid, this.embeddingModel, value], { limit: 1 });
      if (await existing.next()) return;
    }
    finally
    {
      existing.close();
    }

    const origin = channel && stream ? await this.agent.eventManager.resolveStream(channel, stream, { create: false }) : null;
    await this.#storeMemory({ streamUuid: origin?.uuid ?? null, key: value, value });
  }

  async #storeMemory({ streamUuid, key, value, replaceMemoryUids, files })
  {
    const { embeddings: [keyEmbedding, valueEmbedding] } = await this.openAIClient.createEmbeddings({
      input: [key, value], model: this.embeddingModel,
    });
    return await AgentMemory.store({
      agentUuid: this.agent.eventManager.agentUuid, streamUuid, key, value,
      keyEmbedding, valueEmbedding, embeddingModel: this.embeddingModel, replaceMemoryUids, files,
    });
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
