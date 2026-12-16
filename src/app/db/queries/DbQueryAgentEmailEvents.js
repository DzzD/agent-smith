import { DbQueryObject } from '../DbQueryObject.js';

export class DbQueryAgentEmailEvents extends DbQueryObject
{
  constructor()
  {
    super('agent_smith', 'default');

    this._query = `
      SELECT stream.stream_id, stream.agent_uuid, event.sequence,
        event.data #>> '{metadata,email,mailboxId}' AS mailbox_id,
        event.data #>> '{metadata,email,messageId}' AS message_id,
        event.data #>> '{metadata,email,mailRef}' AS mail_ref
      FROM event
      INNER JOIN stream ON stream.uuid = event.stream_uuid
      INNER JOIN channel ON channel.uuid = stream.channel_uuid
      WHERE channel.uid = 'email' AND event.type IN ('input_message', 'output_message')
    `;
  }

  static async findStreamId(agentUuid, mailboxId, messageIds)
  {
    if (!messageIds.length) return null;

    return await this.#find(agentUuid, mailboxId, 'message_id = ANY($3::text[])', messageIds, 'array_position($3::text[], message_id), sequence');
  }

  static async findStreamByMailRef(agentUuid, mailboxId, mailRef)
  {
    return await this.#find(agentUuid, mailboxId, 'mail_ref = $3', mailRef, 'sequence');
  }

  static async #find(agentUuid, mailboxId, condition, value, order)
  {
    const query = new DbQueryAgentEmailEvents();
    try
    {
      await query.search(`agent_uuid = $1 AND mailbox_id = $2 AND ${condition}`, [agentUuid, mailboxId, value], { order, limit: 1 });
      return await query.next() ? query.getFieldValue('stream_id') : null;
    }
    finally
    {
      query.close();
    }
  }
}