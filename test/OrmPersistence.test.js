import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentEventManager } from '../src/AgentEventManager.js';
import { AgentInput } from '../src/AgentInput.js';
import { DbManager } from '../src/app/db/DbManager.js';
import { AgentAgent } from '../src/app/db/models/AgentAgent.js';
import { AgentStream } from '../src/app/db/models/AgentStream.js';
import { AgentAccount } from '../src/app/db/models/AgentAccount.js';
import { AgentStreamBrowserExtensionUser } from '../src/app/db/models/AgentStreamBrowserExtensionUser.js';
import { AgentCalendarSchedule } from '../src/app/db/models/AgentCalendarSchedule.js';
import { TempFileManagerSkill } from '../src/skills/core/TempFileManagerSkill.js';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

test('file scopes isolate ordinary access and allow explicit private copies between streams', async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  const previousDatabase = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  const agent = new Agent({ agentUid: 'file-scope-test' });
  const manager = new TempFileManagerSkill();
  agent.registerSkill(manager);
  try
  {
    const record = new AgentAgent();
    record.uid = agent.agentUid;
    await record.save(true);
    agent.eventManager = agent.createEventManager();
    await agent.eventManager.load();
    const sender = { agentInput: { source: 'webchat' }, streamId: 'room' };
    const receiver = { agentInput: { source: 'matrix' }, streamId: 'room' };
    const senderStream = await agent.eventManager.resolveStream('webchat', 'room');
    await agent.eventManager.resolveStream('matrix', 'room');
    const tempFileName = 'reports/report.txt';
    const reference = { tempFileName };
    await manager.temp_file_create({ ...reference, content: 'original' }, sender);
    const original = (await manager.getFiles('room', sender)).get(tempFileName);
    const listed = async (context) => JSON.parse(await manager.temp_file_list({ name: tempFileName }, context)).files;
    assert.equal((await listed(sender))[0].scope, 'stream');
    assert.deepEqual(await listed(receiver), []);
    await assert.rejects(manager.temp_file_read(reference, receiver), /File not found/);

    const contextSkill = agent.skills.get('AgentContextSkill');
    const importArgs = { inputTempFileName: tempFileName, outputTempFileName: 'imports/report.txt', channel: 'webchat', streamId: 'room' };
    const imported = await contextSkill.agent_context_get_stream_file(importArgs, receiver);
    assert.equal(imported.tempFileName, importArgs.outputTempFileName);
    assert.equal(await manager.temp_file_read(imported, receiver), 'original');
    await assert.rejects(manager.temp_file_read(imported, sender), /File not found/);
    await assert.rejects(contextSkill.agent_context_get_stream_file(importArgs, receiver), /File path conflict/);
    const destination = { inputTempFileName: tempFileName, channel: 'matrix', streamId: 'room' };
    await contextSkill.agent_context_set_stream_file(destination, sender);
    assert.equal(await manager.temp_file_read(reference, receiver), 'original');
    assert.equal((await listed(receiver))[0].scope, 'stream');
    await assert.rejects(contextSkill.agent_context_set_stream_file(destination, sender), /File path conflict/);
    await assert.rejects(manager.temp_file_set_scope({ ...reference, scope: 'global' }, sender), /File path conflict/);
    await manager.temp_file_remove(reference, receiver);

    await manager.temp_file_set_scope({ ...reference, scope: 'global' }, sender);
    assert.equal(await manager.temp_file_read(reference, receiver), 'original');
    assert.equal((await listed(receiver))[0].scope, 'global');
    await assert.rejects(manager.temp_file_remove(reference, receiver), /File not found/);
    await assert.rejects(manager.temp_file_create(reference, receiver), /File path conflict/);
    await manager.temp_file_create({ tempFileName: 'other.txt' }, receiver);
    await assert.rejects(manager.temp_file_move({ tempFileName: 'other.txt', outputTempFileName: tempFileName }, receiver), /File path conflict/);

    const outputTempFileName = 'reports/moved.txt';
    await manager.temp_file_move({ ...reference, outputTempFileName }, sender);
    await manager.temp_file_set_scope({ tempFileName: outputTempFileName, scope: 'stream' }, sender);
    await assert.rejects(manager.temp_file_read({ tempFileName: outputTempFileName }, receiver), /File not found/);
    const client = await database.connect();
    try
    {
      const { rows } = await client.query('SELECT stream_uuid, name, scope FROM file WHERE uuid = $1', [original.uuid]);
      assert.deepEqual(rows, [{ stream_uuid: senderStream.uuid, name: outputTempFileName, scope: 'stream' }]);
    }
    finally
    {
      await client.end();
    }

    const raceName = { tempFileName: 'race.txt' };
    const concurrent = await Promise.allSettled([
      manager.temp_file_create({ ...raceName, scope: 'global' }, sender), manager.temp_file_create(raceName, receiver),
    ]);
    assert.equal(concurrent.filter(({ status }) => status === 'fulfilled').length, 1);
    assert.match(concurrent.find(({ status }) => status === 'rejected').reason.message, /File path conflict/);
  }
  finally
  {
    await DbManager.removeDatabase(database.databaseName);
    if (previousDatabase === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previousDatabase;
  }
});

test('short memory survives an agent restart without changing other agent columns or rows', async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  const previousDatabase = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  const record = new AgentAgent();
  const otherRecord = new AgentAgent();
  const agent = new Agent({ agentUid: 'short-memory' });
  const restarted = new Agent({ agentUid: agent.agentUid });
  try
  {
    Object.assign(record, { uid: agent.agentUid, name: 'Original' });
    otherRecord.uid = 'other-agent';
    await record.save(true);
    await otherRecord.save(true);
    assert.deepEqual(record.shortMemory, []);
    assert.deepEqual(otherRecord.shortMemory, []);

    const eventManager = agent.createEventManager();
    await eventManager.load();
    await eventManager.push({ type: 'input_message', source: 'matrix', streamId: 'room', data: 'Earlier request' });
    const recent = await eventManager.getMemoryHistory('matrix', 'room', 10, { beforeCreatedAt: 'infinity' });
    assert.deepEqual(recent.map(({ content }) => content), ['Earlier request']);
    assert.deepEqual(await eventManager.getMemoryHistory('matrix', 'room', 10, { beforeCreatedAt: '-infinity' }), []);

    await agent.start();
    const written = Promise.withResolvers();
    const saveShortMemory = AgentAgent.saveShortMemory;
    t.mock.method(AgentAgent, 'saveShortMemory', async (agentUuid, facts) =>
    {
      try
      {
        record.name = 'Renamed during the write';
        await record.save();
        await saveShortMemory(agentUuid, facts);
        written.resolve(facts);
      }
      catch (error)
      {
        written.reject(error);
        throw error;
      }
    });
    t.mock.method(agent.memoryEngine.llm, 'generate', async () => ({ assistant_text: '{"fact":"Persist this fact"}' }));
    const input = new AgentInput({ source: 'matrix' });
    input.agent = agent;
    await input.rememberOwnMessage('room', 'Local reply', '2026-12-09T04:31:14.852087+00:00', { source: 'matrix', streamId: 'room' });
    const snapshot = await written.promise;
    await agent.stop();
    const blocks = agent.memoryEngine.getMemoryBlocks();

    assert.deepEqual(await AgentAgent.loadShortMemory(record.uuid), snapshot);
    assert.deepEqual(await AgentAgent.loadShortMemory(otherRecord.uuid), []);
    const reloaded = new AgentAgent();
    try
    {
      await reloaded.search('"uuid" = $1', [record.uuid], { limit: 1 });
      assert.equal(await reloaded.next(), true);
      assert.equal(reloaded.name, 'Renamed during the write');
    }
    finally
    {
      reloaded.close();
    }
    await restarted.start();
    assert.match(blocks[0], /channel="matrix" stream="room">Persist this fact/);
    assert.deepEqual(restarted.memoryEngine.getMemoryBlocks(), blocks);
    const prompt = await restarted.eventManager.buildStreamEventsPrompt('matrix', 'room');
    assert.match(JSON.stringify(prompt), /Earlier request/);
    assert.doesNotMatch(JSON.stringify(prompt), /Local reply/);

    const extracted = Promise.withResolvers();
    t.mock.method(restarted.memoryEngine.llm, 'generate', async ({ messages }) =>
    {
      extracted.resolve({ ...JSON.parse(messages[1].content), ...JSON.parse(messages[2].content) });
      return { assistant_text: '{"fact":null}' };
    });
    await restarted.eventManager.push({ type: 'input_message', source: 'matrix', streamId: 'room', data: 'Next request' });
    const { event, recentEvents } = await extracted.promise;
    assert.equal(event.content, 'Next request');
    assert.deepEqual(recentEvents.map(({ content }) => content), ['Earlier request', 'Local reply']);
    assert.equal(recentEvents[1].datetime, '2026-12-09T04:31:14.852087+00:00');
  }
  finally
  {
    await agent.stop();
    await restarted.stop();
    await DbManager.removeDatabase(database.databaseName);
    if (previousDatabase === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previousDatabase;
  }
});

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
    const { rows: [memory] } = await fixture.query(`
      INSERT INTO memory (agent_uuid, stream_uuid, title, content, description, description_embedding, embedding_model)
      VALUES ($1, $2, 'k', 'v', 'd', '[1,0]', 'test') RETURNING uuid`, [agentId, ordinaryStream.uuid]);
    assert.equal(await ordinaryStream.delete(), true);
    assert.deepEqual((await fixture.query('SELECT agent_uuid, stream_uuid FROM memory WHERE uuid = $1', [memory.uuid])).rows,
      [{ agent_uuid: agentId, stream_uuid: null }]);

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
