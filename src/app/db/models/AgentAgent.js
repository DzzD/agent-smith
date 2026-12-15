/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { CoreAgentAgent } from '../../../core/db/models/CoreAgentAgent.js';

export class AgentAgent extends CoreAgentAgent
{
	async findIdentity({ uid = null, uuid = null })
	{
		try
		{
			await this.search(uuid ? '"uuid" = $1' : '"uid" = $1', [uuid ?? uid], { limit: 1 });
			return await this.next() ? { uuid: this.uuid, uid: this.uid, name: this.name } : null;
		}
		finally
		{
			if (this._searchConnector) this.close();
		}
	}

	static async loadShortMemory(agentUuid)
	{
		const agent = new AgentAgent();
		try
		{
			await agent.search('"uuid" = $1', [agentUuid], { limit: 1 });
			if (!(await agent.next())) throw new Error(`Agent not found: ${agentUuid}`);
			const shortMemory = agent.shortMemory;
			if (shortMemory === undefined)
			{
				throw new Error('Missing agent.short_memory. Apply database migration 21 before starting the agent.');
			}
			return shortMemory;
		}
		finally
		{
			agent.close();
		}
	}

	static async saveShortMemory(agentUuid, facts)
	{
		const agent = new AgentAgent();
		agent.fromRow({ uuid: agentUuid });
		agent.shortMemory = JSON.stringify(facts);
		await agent.save();
	}
}
