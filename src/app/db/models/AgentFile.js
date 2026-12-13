/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { CoreAgentFile } from '../../../core/db/models/CoreAgentFile.js';
import { AgentEvent } from './AgentEvent.js';

export class AgentFile extends CoreAgentFile
{
  constructor(connectionUid = null)
  {
    super(connectionUid);
    this._fields.scope ??= {
      columnName: 'scope', attributeName: '_scope', isPrimaryKey: false,
      dataType: 'text', isNullable: false, defaultValue: "'stream'::text", foreignKey: null,
    };
  }

  get scope()
  {
    return this._scope ?? 'stream';
  }

  set scope(value)
  {
    this._scope = value;
  }

  static async browserExtensionAttachment(streamUuid, fileUuid)
  {
    const file = new AgentFile();
    try
    {
      await file.search("stream_uuid = $1 AND uuid = $2 AND (name LIKE 'browser\\_extension/attachments/%' OR name LIKE 'chrome/attachments/%')", [streamUuid, fileUuid]);
      if (!await file.next() || !file.eventUuid) return null;

      const event = new AgentEvent();
      try
      {
        const filter = "uuid = $1 AND stream_uuid = $2 AND type IN ('input_message', 'output_message')";
        await event.search(filter, [file.eventUuid, streamUuid]);
        return await event.next() ? { data: file.data, mimeType: file.mimeType } : null;
      }
      finally
      {
        event.close();
      }
    }
    finally
    {
      file.close();
    }
  }
}
