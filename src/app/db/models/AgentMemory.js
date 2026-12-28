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

	constructor(connectionUid = null)
	{
		super(connectionUid);
		this._fields.consolidated_from ??= {
			columnName: 'consolidated_from', attributeName: '_consolidatedFrom', isPrimaryKey: false,
			dataType: 'ARRAY', isNullable: false, defaultValue: "'{}'::uuid[]", foreignKey: null,
		};
	}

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
		mode = query === undefined ? 'semantic' : 'lexical', lightweight = false, includeVersion = false,
		requireSemanticMinimum = false })
	{
		const memories = new DbQueryAgentMemories('default', { mode, lightweight });
		try
		{
			const params = mode === 'lexical' ? [query, agentUuid] : [JSON.stringify(embedding), agentUuid, minimumScore];
			if (mode === 'hybrid') params.push(query);
			const where = mode === 'semantic' ? '"score" >= $3'
			: mode === 'hybrid' && requireSemanticMinimum ? '"pertinence" >= $3' : null;
			await memories.search(where, params, { order: '"score" DESC, "memory_uuid"', limit });

			while (await memories.next())
			{
				const score = Number(memories.getFieldValue('score'));
				const rawPertinence = memories.getFieldValue('pertinence');
				const pertinence = rawPertinence == null ? null : Number(rawPertinence);
				if (lightweight)
				{
					const reference = { memoryUid: memories.memory.uuid, description: memories.memory.description, score,
						...(Number.isFinite(pertinence) ? { pertinence } : {}) };
					if (includeVersion) reference.version = memories.getFieldValue('memory_version');
					yield reference;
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

	static async #readConsolidationBatch(agentUuid, references, connectionUid, lock = false)
	{
		const memories = new DbQueryAgentMemories(connectionUid, { mode: 'consolidation', lock });
		const memoryUids = references.map(({ memoryUid }) => memoryUid);
		const versions = references[0].version === undefined ? null : references.map(({ version }) => version);
		const batch = [];
		try
		{
			await memories.search(null, [agentUuid, memoryUids, versions]);
			while (await memories.next())
			{
				const { uuid: memoryUid, streamUuid, _consolidatedFrom: consolidatedFrom, title, description, content } = memories.memory;
				const version = memories.getFieldValue('memory_version');
				batch.push({ memoryUid, version, streamUuid, title, description, content, consolidatedFrom });
			}
			return batch.length === references.length ? batch : null;
		}
		finally
		{
			if (!lock) memories.close();
		}
	}

	static async loadConsolidationBatch(agentUuid, references)
	{
		const connectionUid = `memory-${process.pid}-${++this.#transactionSequence}`;
		return await this.#readConsolidationBatch(agentUuid, references, connectionUid);
	}

	static async consolidate(agentUuid, references, merges)
	{
		const connectionUid = `memory-${process.pid}-${++this.#transactionSequence}`;
		const connector = DbManager.getConnector('agent_smith', connectionUid);
		await connector.beginTransaction();
		try
		{
			const batch = await this.#readConsolidationBatch(agentUuid, references, connectionUid, true);
			if (!batch)
			{
				await connector.rollback();
				return null;
			}
			const originals = new Map(batch.map(memory => [memory.memoryUid, memory]));
			const available = new Set(originals.keys());
			const replacements = [];
			for (const { memoryUids, title, description, content, descriptionEmbedding, embeddingModel } of merges)
			{
				if (memoryUids.length < 2 || memoryUids.some(memoryUid => !available.delete(memoryUid)))
				{
					throw new Error('Consolidation must replace distinct memories from the selected batch.');
				}
				const memory = new AgentMemory(connectionUid);
				const sources = memoryUids.map(memoryUid => originals.get(memoryUid));
				const origin = sources[0].streamUuid;
				const streamUuid = sources.every(source => source.streamUuid === origin) ? origin : null;
				memory._consolidatedFrom = [...new Set(sources.flatMap(({ memoryUid, consolidatedFrom }) => [memoryUid, ...consolidatedFrom]))];
				Object.assign(memory, { agentUuid, streamUuid, title, description, content, embeddingModel,
					descriptionEmbedding: JSON.stringify(descriptionEmbedding) });
				await memory.#replaceConsolidated(memoryUids);
				replacements.push({ memoryUids, reference: { memoryUid: memory.uuid, description } });
			}
			const stored = await this.#readConsolidationBatch(agentUuid, replacements.map(({ reference }) => reference), connectionUid, true);
			const versions = new Map(stored.map(({ memoryUid, version }) => [memoryUid, version]));
			for (const { reference } of replacements) reference.version = versions.get(reference.memoryUid);
			await connector.commit();
			this.#invalidateSearch(agentUuid);
			return replacements;
		}
		catch (error)
		{
			await connector.rollback();
			throw error;
		}
		finally
		{
			connector.close();
		}
	}

	async #replaceConsolidated(memoryUids)
	{
		if (!await super.save(true) || !this.uuid) throw new Error('Could not save consolidated memory.');
		const files = new AgentMemoryFile(this._connectionUid);
		await files.search('memory_uuid = ANY($1::uuid[]) ORDER BY uuid FOR UPDATE', [memoryUids]);
		const attachments = [];
		while (await files.next())
		{
			const attachment = new AgentMemoryFile(this._connectionUid);
			attachment.fromRow({ uuid: files.uuid, memory_uuid: files.memoryUuid });
			attachments.push(attachment);
		}
		for (const attachment of attachments)
		{
			attachment.memoryUuid = this.uuid;
			if (!await attachment.save()) throw new Error('Could not preserve consolidated memory attachment.');
		}
		for (const memoryUid of memoryUids)
		{
			const obsoleteMemory = new AgentMemory(this._connectionUid);
			obsoleteMemory.uuid = memoryUid;
			if (!await super.delete.call(obsoleteMemory)) throw new Error('Could not delete consolidated memory source.');
		}
	}

	static async getForAgent(agentUuid, memoryUid)
	{
		const memory = new AgentMemory();
		try
		{
			await memory.search('"agent_uuid" = $1 AND ("uuid" = $2 OR "consolidated_from" @> ARRAY[$2::uuid])', [agentUuid, memoryUid], { limit: 1 });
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
				await replacements.search('"uuid" = ANY($1::uuid[])', [replaceMemoryUids], { order: '"uuid" FOR UPDATE' });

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
