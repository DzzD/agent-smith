/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { randomUUID } from 'node:crypto';
import { CoreAgentStream } from '../../../core/db/models/CoreAgentStream.js';
import { DbManager } from '../DbManager.js';
import { DbQueryAgentFiles } from '../queries/DbQueryAgentFiles.js';
import { AgentEvent } from './AgentEvent.js';
import { AgentMemory } from './AgentMemory.js';

export class AgentStream extends CoreAgentStream
{
  async delete()
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    const searches = [];
    try
    {
      await transaction.beginTransaction();
      let result = false;
      try
      {
        result = await this.#deleteStream(connectionUid, searches);
      }
      catch (error)
      {
        await transaction.rollback();
        throw error;
      }
      await transaction.commit();
      return result;
    }
    finally
    {
      for (const search of searches) search.close();
      transaction.close();
    }
  }

  async #deleteStream(connectionUid, searches)
  {
    const uuid = this.uuid;
    const stream = new AgentStream(connectionUid);
    await stream.search('uuid = $1 FOR UPDATE', [uuid]);
    searches.push(stream);
    if (!await stream.next()) return false;

    const files = new DbQueryAgentFiles(connectionUid);
    searches.push(files);
    await files.search('stream_uuid = $1 OR event_uuid IN (SELECT uuid FROM event WHERE stream_uuid = $1)', [uuid]);
    while (await files.next()) await files.file.delete();

    for (const model of [new AgentMemory(connectionUid), new AgentEvent(connectionUid)])
    {
      await model.search('stream_uuid = $1', [uuid]);
      searches.push(model);
      while (await model.next()) await model.delete();
    }

    return await super.delete.call(stream);
  }
}
