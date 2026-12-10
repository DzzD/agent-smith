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
	static #searchRevision = 0;
	static #unknownAgentRevision = 0;
	static #agentRevisions = new Map();

	static getSearchRevision(agentUuid)
	{
		return Math.max(this.#unknownAgentRevision, this.#agentRevisions.get(agentUuid) ?? 0);
	}

	static #invalidateSearch(agentUuid)
	{
		const revision = ++this.#searchRevision;
		if (agentUuid) this.#agentRevisions.set(agentUuid, revision);
		else this.#unknownAgentRevision = revision;
	}

	async save(forceInsert = false)
	{
		const saved = await super.save(forceInsert);
		if (saved) AgentMemory.#invalidateSearch(this.agentUuid);
		return saved;
	}

	async delete()
	{
		const deleted = await super.delete();
		if (deleted) AgentMemory.#invalidateSearch(this.agentUuid);
		return deleted;
	}

	static async store({ agentUuid, streamUuid = null, title, content, description, descriptionEmbedding, embeddingModel,
		replaceMemoryUids = [], files = [] })
	{
		const connectionUid = `memory-${process.pid}-${++this.#transactionSequence}`;
		const memory = new AgentMemory(connectionUid);
		Object.assign(memory, {
						agentUuid, streamUuid, title, content, description, embeddingModel,
						descriptionEmbedding: JSON.stringify(descriptionEmbedding),
		});
		await memory.saveReplacing(replaceMemoryUids, files);
		return { memoryUid: memory.uuid, files: await AgentMemoryFile.listForMemory(memory.uuid) };
	}

	static async *searchMemories({ agentUuid, query, embedding, embeddingModel, minimumScore, limit,
		mode = query === undefined ? 'semantic' : 'lexical', lightweight = false })
	{
		const memories = new DbQueryAgentMemories('default', { mode, lightweight });
		try
		{
			const params = mode === 'lexical' ? [query, agentUuid] : [JSON.stringify(embedding), agentUuid, embeddingModel, minimumScore];
			if (mode === 'hybrid') params.push(query);
			await memories.search(mode === 'semantic' ? '"score" >= $4' : null, params, { order: '"score" DESC, "memory_uuid"', limit });

			while (await memories.next())
			{
				const score = Number(memories.getFieldValue('score'));
				if (lightweight)
				{
					yield { memoryUid: memories.getFieldValue('memory_uuid'), description: memories.getFieldValue('description'), score };
					continue;
				}
				yield { ...await memories.memory.#withFiles(), score };
			}
		}
		finally
		{
			memories.close();
		}
	}

	static async getForAgent(agentUuid, memoryUid)
	{
		const memory = new AgentMemory();
		try
		{
			await memory.search('"agent_uuid" = $1 AND "uuid" = $2', [agentUuid, memoryUid], { limit: 1 });
			return await memory.next() ? await memory.#withFiles() : null;
		}
		finally
		{
			memory.close();
		}
	}

	async #withFiles()
	{
		const { uuid, streamUuid, title, description, content, embeddingModel } = this;
		return { memoryUid: uuid, streamUuid, title, description, content, embeddingModel, files: await AgentMemoryFile.listForMemory(uuid) };
	}

	static async deleteForAgent(agentUuid, memoryUid)
	{
		const memory = new AgentMemory();
		try
		{
			await memory.search('"agent_uuid" = $1 AND "uuid" = $2', [agentUuid, memoryUid], { limit: 1 });
			if (!await memory.next()) return null;
			const { uuid } = memory;
			return await memory.delete() ? uuid : null;
		}
		finally
		{
			memory.close();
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

			if (!await super.save(true)) throw new Error('Could not save long-term memory.');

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
				await super.delete.call(obsoleteMemory);
			}

			await connector.commit();
			AgentMemory.#invalidateSearch(this.agentUuid);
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
