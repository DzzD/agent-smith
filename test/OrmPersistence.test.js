import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { AgentEventManager } from '../src/AgentEventManager.js';
import { DbManager } from '../src/app/db/DbManager.js';
import { AgentStream } from '../src/app/db/models/AgentStream.js';
import { AgentAccount } from '../src/app/db/models/AgentAccount.js';
import { AgentStreamBrowserExtensionUser } from '../src/app/db/models/AgentStreamBrowserExtensionUser.js';
import { AgentCalendarSchedule } from '../src/app/db/models/AgentCalendarSchedule.js';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

test('calendar transitions and account persistence use an isolated PostgreSQL database', async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  const fixture = await database.connect();
  const agentUid = `orm-test-${randomUUID()}`;
  let agentId;

  try
  {
    const agent = await fixture.query('INSERT INTO agent (uid) VALUES ($1) RETURNING uuid', [agentUid]);
    agentId = agent.rows[0].uuid;

    const nextAt = new Date('2026-12-01T10:00:00Z');
    const schedule = { kind: 'once', runAt: nextAt.toISOString() };
    const entry = new AgentCalendarSchedule();
    Object.assign(entry, { agentUuid: agentId, instructions: 'test', replyTo: { source: 'matrix', streamId: 'room' }, schedule, nextAt, remaining: 1 });
    await entry.save();
    assert.deepEqual(await AgentCalendarSchedule.due(agentId, nextAt), [entry.toEntry()]);
    assert.equal(await AgentCalendarSchedule.find(randomUUID(), entry.id), null);
    const loaded = await AgentCalendarSchedule.find(agentId, entry.id);
    Object.assign(loaded, { replyTo: null, running: true });
    await loaded.save();
    assert.deepEqual(await AgentCalendarSchedule.due(agentId, nextAt), []);
    assert.equal((await AgentCalendarSchedule.find(agentId, entry.id)).replyTo, null);
    await loaded.delete();
    assert.deepEqual(await AgentCalendarSchedule.list(agentId), []);

    const stream = await fixture.query(`INSERT INTO stream (agent_uuid, channel_uuid, stream_id)
      SELECT $1, uuid, 'child' FROM channel WHERE uid = 'task' RETURNING uuid`, [agentId]);
    const streamUuid = stream.rows[0].uuid;
    const event = await fixture.query(`INSERT INTO event (stream_uuid, type, data) VALUES ($1, 'input_message', '{}') RETURNING uuid`, [streamUuid]);
    await fixture.query(`INSERT INTO file (agent_uuid, event_uuid, name) VALUES ($1, $2, 'event-only')`, [agentId, event.rows[0].uuid]);
    await fixture.query(`INSERT INTO file (agent_uuid, name) VALUES ($1, 'global')`, [agentId]);

    const manager = new AgentEventManager({ agentUid });
    await manager.deleteTaskStream('child');
    await manager.deleteTaskStream('child');
    assert.equal((await fixture.query('SELECT uuid FROM stream WHERE uuid = $1', [streamUuid])).rowCount, 0);
    assert.deepEqual((await fixture.query('SELECT name FROM file WHERE agent_uuid = $1', [agentId])).rows, [{ name: 'global' }]);

    const ordinaryStream = new AgentStream();
    const { rows: [ordinaryRow] } = await fixture.query(`INSERT INTO stream (agent_uuid, channel_uuid, stream_id)
      SELECT $1, uuid, 'ordinary' FROM channel WHERE uid = 'webchat' RETURNING uuid`, [agentId]);
    ordinaryStream.uuid = ordinaryRow.uuid;
    await fixture.query(`INSERT INTO memory (agent_uuid, stream_uuid, key, value, key_embedding, value_embedding, embedding_model)
      VALUES ($1, $2, 'k', 'v', '[1,0]', '[1,0]', 'test')`, [agentId, ordinaryStream.uuid]);
    assert.equal(await ordinaryStream.delete(), true);
    assert.equal((await fixture.query('SELECT uuid FROM memory WHERE stream_uuid = $1', [ordinaryStream.uuid])).rowCount, 0);

    const tokenHash = '0'.repeat(64);
    assert.equal(await AgentAccount.add(agentUid, 'owner', tokenHash, 'Owner'), true);
    assert.equal(await AgentAccount.grantPermission(agentUid, 'owner', 'browser-extension:use'), true);
    assert.equal(await AgentAccount.grantPermission(agentUid, 'owner', 'statistics:read'), true);
    const account = await AgentAccount.authenticate(agentUid, 'owner', tokenHash);
    assert.deepEqual(account.permissions, ['browser-extension:use', 'statistics:read']);
    assert.equal(await AgentAccount.revokePermission(agentUid, 'owner', 'statistics:read'), true);
    assert.deepEqual((await AgentAccount.list(agentUid))[0].permissions, ['browser-extension:use']);
    await fixture.query(`WITH chat AS (
      INSERT INTO stream (agent_uuid, channel_uuid, stream_id)
      SELECT $1, uuid, 'chat' FROM channel WHERE uid = 'browser_extension' RETURNING uuid
    ) INSERT INTO stream_browser_extension_user (agent_uuid, stream_uuid, agent_account_uuid) SELECT $1, uuid, $2 FROM chat`,
    [agentId, account.uuid]);
    assert.equal(await AgentStreamBrowserExtensionUser.deleteChat(account, 'chat'), true);
    assert.equal(await AgentStreamBrowserExtensionUser.deleteChat(account, 'chat'), false);
  }
  finally
  {
    if (agentId)
    {
      await fixture.query('DELETE FROM file WHERE agent_uuid = $1', [agentId]);
      await fixture.query('DELETE FROM event WHERE stream_uuid IN (SELECT uuid FROM stream WHERE agent_uuid = $1)', [agentId]);
      await fixture.query('DELETE FROM memory WHERE agent_uuid = $1', [agentId]);
      await fixture.query('DELETE FROM stream WHERE agent_uuid = $1', [agentId]);
      await fixture.query('DELETE FROM agent_account_permission WHERE agent_account_uuid IN (SELECT uuid FROM agent_account WHERE agent_uuid = $1)', [agentId]);
      await fixture.query('DELETE FROM agent_account WHERE agent_uuid = $1', [agentId]);
      await fixture.query('DELETE FROM agent WHERE uuid = $1', [agentId]);
    }
    await fixture.end();
    await DbManager.removeDatabase(database.databaseName);
    delete process.env.AGENT_PG_DB;
  }
});
