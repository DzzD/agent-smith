/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { CoreAgentMemoryFile } from '../../../core/db/models/CoreAgentMemoryFile.js';
import { DbQueryAgentMemoryFiles } from '../queries/DbQueryAgentMemoryFiles.js';

export class AgentMemoryFile extends CoreAgentMemoryFile
{
	static async getForAgent(agentUuid, memoryFileUid)
	{
		const file = new AgentMemoryFile();
		try
		{
			await file.search(`
				"uuid" = $1 AND "memory_uuid" IN (SELECT "uuid" FROM "memory" WHERE "agent_uuid" = $2)
			`, [memoryFileUid, agentUuid], { limit: 1 });
			if (!(await file.next())) throw new Error(`Memory file not found or inaccessible: ${memoryFileUid}`);

			const { uuid, memoryUuid, name, mimeType, description, data } = file;
			return { uuid, memoryUuid, name, mimeType, description, data };
		}
		finally
		{
			file.close();
		}
	}

	static async listForMemory(memoryUuid)
	{
		const query = new DbQueryAgentMemoryFiles();
		const files = [];
		try
		{
			await query.search('"memory_uuid" = $1', [memoryUuid], { order: '"memory_file"->>\'name\' ASC' });

			while (await query.next())
			{
				const { uuid, name, mimeType, description } = query.memoryFile;
				files.push({ memoryFileUid: uuid, name, mimeType, description, size: query.size });
			}
		}
		finally
		{
			query.close();
		}

		return files;
	}
}
