/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { CoreAgentEvent } from '../../../core/db/models/CoreAgentEvent.js';

export class AgentEvent extends CoreAgentEvent
{
	static async chromeHistory(streamUuid, before)
	{
		const event = new AgentEvent();
		const messages = [];
		const filter = "stream_uuid = $1 AND type IN ('input_message', 'output_message')";
		try
		{
			const options = { order: 'sequence DESC', limit: 100 };
			if (before === null) await event.search(filter, [streamUuid], options);
			else await event.search(`${filter} AND sequence < $2`, [streamUuid, before], options);
			while (await event.next())
			{
				const { data } = event;
				messages.push({
					sequence: String(event.sequence), type: event.type,
					message: this.#chromeHistoryText(data.data), url: this.#chromeHistoryText(data.url),
					format: this.#chromeHistoryText(data.dataType), attachments: data.attachments ?? null,
					messageId: this.#chromeHistoryText(data.messageId), parentMessageId: this.#chromeHistoryText(data.parentMessageId),
				});
			}
			return { messages: messages.reverse() };
		}
		finally
		{
			event.close();
		}
	}

	static #chromeHistoryText(value)
	{
		return value == null ? null : typeof value === 'string' ? value : JSON.stringify(value);
	}

	async save(...args)
	{
		const result = await super.save(...args);
		const files = await this.getAgentFiles();

		if (files)
		{
			try
			{
				while (await files.next())
				{
					if (files.active !== this.active)
					{
						files.active = this.active;
						await files.save();
					}
				}
			}
			finally
			{
				files.close();
			}
		}

		return result;
	}
}
