/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { CoreAgentMemory } from '../../../core/db/models/CoreAgentMemory.js';
import { DbManager } from '../DbManager.js';
import { DbQueryAgentMemories } from '../queries/DbQueryAgentMemories.js';
import { AgentMemoryFile } from './AgentMemoryFile.js';

export class AgentMemory extends CoreAgentMemory
{
	static #transactionSequence = 0;

	static async store({ agentUuid, streamUuid = null, key, value, keyEmbedding, valueEmbedding, embeddingModel,
		replaceMemoryUids = [], files = [] })
	{
		const connectionUid = `memory-${process.pid}-${++this.#transactionSequence}`;
		const memory = new AgentMemory(connectionUid);
		Object.assign(memory, {
			agentUuid, streamUuid, key, value, embeddingModel,
			keyEmbedding: JSON.stringify(keyEmbedding), valueEmbedding: JSON.stringify(valueEmbedding),
		});
		await memory.saveReplacing(replaceMemoryUids, files);
		return { memoryUid: memory.uuid, files: await AgentMemoryFile.listForMemory(memory.uuid) };
	}

	static async *searchByEmbedding({ agentUuid, embedding, embeddingModel, minimumScore, limit })
	{
		const memories = new DbQueryAgentMemories();
		try
		{
			const params = [JSON.stringify(embedding), agentUuid, embeddingModel, minimumScore];
			await memories.search('"score" >= $4', params, { order: '"score" DESC', limit });

			while (await memories.next())
			{
				const { uuid, streamUuid, key, value, embeddingModel } = memories.memory;
				yield {
					memoryUid: uuid, streamUuid, key, value, embeddingModel,
					keySimilarity: Number(memories.getFieldValue('key_similarity')),
					valueSimilarity: Number(memories.getFieldValue('value_similarity')),
					score: Number(memories.getFieldValue('score')),
					files: await AgentMemoryFile.listForMemory(uuid),
				};
			}
		}
		finally
		{
			memories.close();
		}
	}

	async saveReplacing(replaceMemoryUids = [], files = [])
	{
		const connector = DbManager.getConnector(this._databaseName, this._connectionUid);
		const replacements = new AgentMemory(this._connectionUid);
		let replacementsSearched = false;

		await connector.beginTransaction();

		try
		{
			if (replaceMemoryUids.length > 0)
			{
				replacementsSearched = true;
				await replacements.search('"uuid" = ANY($1::uuid[])', [replaceMemoryUids]);

				const foundMemoryUids = new Set();

				while (await replacements.next())
				{
					if (replacements.agentUuid !== this.agentUuid)
					{
						throw new Error('Every replaced memory must be accessible to the current agent.');
					}

					foundMemoryUids.add(replacements.uuid);
				}

				if (foundMemoryUids.size !== replaceMemoryUids.length)
				{
					throw new Error('Every replaced memory must exist and be accessible to the current agent.');
				}
			}

			await this.save(true);

			for (const file of files)
			{
				const memoryFile = new AgentMemoryFile(this._connectionUid);
				memoryFile.memoryUuid = this.uuid;
				memoryFile.name = file.name;
				memoryFile.mimeType = file.mimeType ?? null;
				memoryFile.data = file.data;
				memoryFile.description = file.description ?? null;
				await memoryFile.save(true);
			}

			for (const memoryUid of replaceMemoryUids)
			{
				const obsoleteMemory = new AgentMemory(this._connectionUid);
				obsoleteMemory.uuid = memoryUid;
				await obsoleteMemory.delete();
			}

			await connector.commit();
			return this;
		}
		catch (error)
		{
			await connector.rollback();
			throw error;
		}
		finally
		{
			if (replacementsSearched)
			{
				replacements.close();
			}

			connector.close();
		}
	}
}
