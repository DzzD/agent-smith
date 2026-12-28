import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { AgentAgent } from '../src/app/db/models/AgentAgent.js';
import { AgentMemory } from '../src/app/db/models/AgentMemory.js';
import { DbManager } from '../src/app/db/DbManager.js';
import { MemorySkill } from '../src/skills/core/MemorySkill.js';
import { TempFileManagerSkill } from '../src/skills/core/TempFileManagerSkill.js';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

test('semantic recall uses the current embedding endpoint, key and model', async t =>
{
  let configuration = { url: 'https://first.example.test', apiKey: 'first-key', model: 'first-model', minimumScore: 0.4 };
  const skill = new MemorySkill({ settings: { then: resolve => resolve({ ...configuration }) } });
  skill.agent = { eventManager: { agentUuid: 'test-agent' }, inlineToolMaxSize: 1000 };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    requests.push({ url: String(url), key: new Headers(options.headers).get('authorization'), model: JSON.parse(options.body).model });
    return Response.json({ data: [{ embedding: [1, 0] }] });
  });
  const searches = [];
  t.mock.method(AgentMemory, 'searchMemories', async function* (options)
  {
    searches.push(options);
  });
  await skill.memory_remember({ query: 'First' });
  configuration = { url: 'https://second.example.test', apiKey: 'second-key', model: 'second-model', minimumScore: 0.6 };
  await skill.memory_remember({ query: 'Second' });
  assert.deepEqual(requests.map(({ url, key, model }) => [new URL(url).hostname, key, model]), [
    ['first.example.test', 'Bearer first-key', 'first-model'],
    ['second.example.test', 'Bearer second-key', 'second-model'],
  ]);
  assert.deepEqual(searches.map(({ embeddingModel, minimumScore }) => [embeddingModel, minimumScore]), [
    ['first-model', 0.4], ['second-model', 0.6],
  ]);
});

test('consolidation rejects stale originals and preserves attachments atomically', { timeout: 15000 }, async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  const previousDatabase = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  const client = await database.connect();
  try
  {
    const agent = new AgentAgent();
    agent.uid = 'consolidation-agent';
    await agent.save(true);
    const agentUuid = agent.uuid;
    const store = async (title, files = []) => await AgentMemory.store({
      agentUuid, title, content: title, description: title, descriptionEmbedding: [1, 0], embeddingModel: 'test', files,
    });
    const first = await store('Atlas first', [{ name: 'reference.txt', data: Buffer.from('attachment') }]);
    const second = await store('Atlas second');
    const unrelated = await store('Unrelated');
    const references = [];
    for await (const item of AgentMemory.searchMemories({ agentUuid, query: 'Atlas', lightweight: true, includeVersion: true }))
    {
      references.push(item);
    }
    assert.equal(references.length, 2);
    assert.ok(references.every(({ version }) => version));
    const { memoryUid: firstUid } = first;
    const { memoryUid: secondUid } = second;
    const merge = { memoryUids: [firstUid, secondUid], title: 'Atlas', description: 'Atlas combined', content: 'Both details',
      descriptionEmbedding: [0, 1], embeddingModel: 'test' };
    assert.equal((await AgentMemory.loadConsolidationBatch(agentUuid, references)).length, 2);
    await client.query('UPDATE memory SET content = $1 WHERE uuid = $2', ['New details', secondUid]);
    assert.equal(await AgentMemory.consolidate(agentUuid, references, [merge]), null);
    assert.ok(await AgentMemory.getForAgent(agentUuid, firstUid));
    assert.equal((await AgentMemory.getForAgent(agentUuid, secondUid)).content, 'New details');

    const refreshed = [];
    for await (const item of AgentMemory.searchMemories({ agentUuid, query: 'Atlas', lightweight: true, includeVersion: true })) refreshed.push(item);
    await assert.rejects(AgentMemory.consolidate(agentUuid, refreshed, [merge, merge]), /distinct memories/);
    assert.deepEqual((await AgentMemory.getForAgent(agentUuid, firstUid)).files, first.files);
    assert.equal((await AgentMemory.getForAgent(agentUuid, secondUid)).content, 'New details');
    assert.equal((await client.query('SELECT count(*)::int AS count FROM memory WHERE agent_uuid = $1', [agentUuid])).rows[0].count, 3);

    const afterRace = await Promise.all([AgentMemory.consolidate(agentUuid, refreshed, [merge]), AgentMemory.consolidate(agentUuid, refreshed, [merge])]);
    assert.equal(afterRace.filter(Boolean).length, 1);
    const [{ reference }] = afterRace.find(Boolean);
    assert.ok(reference.version);
    assert.equal((await client.query('SELECT uuid FROM memory WHERE uuid = ANY($1::uuid[])', [[firstUid, secondUid]])).rowCount, 0);
    assert.equal((await AgentMemory.getForAgent(agentUuid, unrelated.memoryUid)).content, 'Unrelated');
    const merged = await AgentMemory.getForAgent(agentUuid, reference.memoryUid);
    assert.equal(merged.content, 'Both details');
    assert.deepEqual(merged.files, first.files);
    assert.deepEqual(await AgentMemory.getForAgent(agentUuid, firstUid), merged);
    assert.deepEqual(await AgentMemory.getForAgent(agentUuid, secondUid), merged);
    assert.equal(await AgentMemory.deleteForAgent(agentUuid, firstUid), null);
    const { rows: [row] } = await client.query('SELECT description_embedding::text FROM memory WHERE uuid = $1', [reference.memoryUid]);
    assert.equal(row.description_embedding, '[0,1]');

    const foreignAgent = new AgentAgent();
    foreignAgent.uid = 'foreign-consolidation-agent';
    await foreignAgent.save(true);
    assert.equal(await AgentMemory.getForAgent(foreignAgent.uuid, firstUid), null);

    const third = await store('Atlas third');
    const nextBatch = [];
    for await (const item of AgentMemory.searchMemories({ agentUuid, query: 'Atlas', lightweight: true, includeVersion: true })) nextBatch.push(item);
    const [final] = await AgentMemory.consolidate(agentUuid, nextBatch, [{
      ...merge, memoryUids: [reference.memoryUid, third.memoryUid], content: 'All details',
    }]);
    const finalMemory = await AgentMemory.getForAgent(agentUuid, final.reference.memoryUid);
    assert.equal(finalMemory.content, 'All details');
    assert.deepEqual(await AgentMemory.getForAgent(agentUuid, firstUid), finalMemory);
    assert.deepEqual(await AgentMemory.getForAgent(agentUuid, reference.memoryUid), finalMemory);
  }
  finally
  {
    await client.end();
    await DbManager.removeDatabase(database.databaseName);
    if (previousDatabase === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previousDatabase;
  }
});

test('migrates existing memory and reindexes its description without replacing its file', { timeout: 15000 }, async (t) =>
{
  let legacy;
  let fileUid;
  const database = await PostgresTestDatabase.create(t, {
    async beforeUpdate(database)
    {
      const fixture = await database.connect();
      try
      {
        const directory = new URL('../database/init/', import.meta.url);
        const names = (await readdir(directory)).filter(name => /^0(?:0[1-9]|1\d|2[01])-/.test(name)).sort();
        for (const name of names) await fixture.query((await readFile(new URL(name, directory), 'utf8')).trimStart());
        await fixture.query("UPDATE database_metadata SET value = '21' WHERE code = 'version_db'");
        await fixture.query("INSERT INTO agent (uid) VALUES ('legacy')");
        ({ rows: [legacy] } = await fixture.query(`INSERT INTO memory (agent_uuid, key, value, key_embedding, value_embedding, embedding_model)
          SELECT uuid, 'Atlas', 'Original OCR notes', '[1,0]', '[0,1]', 'old-model' FROM agent WHERE uid = 'legacy'
          RETURNING uuid, updated_at`));
        const { rows } = await fixture.query("INSERT INTO memory_file (memory_uuid, name, data) VALUES ($1, 'notes', 'attachment') RETURNING uuid",
          [legacy.uuid]);
        fileUid = rows[0].uuid;
      }
      finally
      {
        await fixture.end();
      }
    },
  });
  if (!database) return;

  const previousDatabase = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  const fixture = await database.connect();
  const agent = new Agent({ agentUid: 'legacy' });
  const skill = new MemorySkill({ apiKey: 'test-key', model: 'memory-model' });
  try
  {
    agent.registerSkill(skill);
    await agent.start();
    t.mock.method(agent.memoryEngine.llm, 'generate', async () => ({ assistant_text: '{"title":"Atlas","description":"Atlas OCR project"}' }));
    t.mock.method(skill.openAIClient, 'createEmbeddings', async () => ({ embeddings: [[1, 0]] }));
    const { rows: [migrated] } = await fixture.query('SELECT * FROM memory WHERE uuid = $1', [legacy.uuid]);
    assert.deepEqual([migrated.title, migrated.content, migrated.description, migrated.description_embedding, migrated.embedding_model, migrated.updated_at],
      ['Atlas', 'Original OCR notes', 'Atlas', null, 'old-model', legacy.updated_at]);
    assert.deepEqual(await skill.memory_remember({ query: 'Atlas' }), []);
    const [lexical] = await skill.memory_remember({ query: 'OCR', mode: 'lexical' });
    assert.equal(lexical.files[0].memoryFileUid, fileUid);
    assert.deepEqual(await agent.memoryEngine.enqueueLegacyMemories(), { status: 'queued', count: 1 });
    let results;
    for (let attempt = 0; attempt < 60; attempt++)
    {
      results = await skill.memory_remember({ query: 'Atlas' });
      if (results.length) break;
      await delay(25);
    }
    assert.equal(results.length, 1);
    assert.equal(results[0].memoryUid, legacy.uuid);
    assert.equal(results[0].files[0].memoryFileUid, fileUid);
    assert.equal(results[0].description, 'Atlas OCR project');
    assert.equal(results[0].content, 'Original OCR notes');
    assert.deepEqual(await agent.memoryEngine.enqueueLegacyMemories(), { status: 'queued', count: 0 });
  }
  finally
  {
    await agent.stop();
    await fixture.end();
    await DbManager.removeDatabase(database.databaseName);
    if (previousDatabase === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previousDatabase;
  }
});

test('queues durable memories independently and retrieves their contents and files across streams', { timeout: 15000 }, async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  const previousDatabase = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  const agent = new Agent({ agentUid: 'memory-test-agent' });
  const skill = new MemorySkill({ apiKey: 'test-key', model: 'memory-model' });
  const tempFiles = new TempFileManagerSkill();
  const input = new AgentInput({ source: 'webchat' });
  const releasePreparation = Promise.withResolvers();
  try
  {
    for (const uid of [agent.agentUid, 'other-agent'])
    {
      const record = new AgentAgent();
      record.uid = uid;
      await record.save(true);
    }
    const otherAgent = new AgentAgent();
    await otherAgent.search('"uid" = $1', ['other-agent']);
    await otherAgent.next();
    const foreignAgentUuid = otherAgent.uuid;
    otherAgent.close();

    agent.registerSkill(tempFiles);
    agent.registerSkill(skill);
    await agent.start();
    input.agent = agent;
    const contextA = { agentInput: input, streamId: 'memory-a' };
    const contextB = { agentInput: input, streamId: 'memory-b' };
    const streamA = await agent.eventManager.resolveStream(input.source, contextA.streamId);
    const streamB = await agent.eventManager.resolveStream(input.source, contextB.streamId);
    const agentUuid = agent.eventManager.agentUuid;
    const prepared = [];
    const extracted = Promise.withResolvers();
    t.mock.method(agent.memoryEngine.llm, 'generate', async ({ messages }) =>
    {
      if (messages.length === 3)
      {
        extracted.resolve();
        return { assistant_text: '{"fact":null}' };
      }
      const { content } = JSON.parse(messages[1].content);
      prepared.push(content);
      if (content === 'Atlas OCR documentation') await releasePreparation.promise;
      if (content === 'broken memory') throw new Error('preparation failed');
      return { assistant_text: JSON.stringify({ title: `Title: ${content}`, description: `Description: ${content}` }) };
    });
    const embedding = t.mock.method(skill.openAIClient, 'createEmbeddings', async ({ input }) => ({
      embeddings: input.map(text => text.includes('secondary') ? [0.8, 0.6] : [1, 0]),
    }));
    const persisted = Promise.withResolvers();
    const replacement = Promise.withResolvers();
    const store = AgentMemory.store;
    t.mock.method(AgentMemory, 'store', async (request) =>
    {
      const result = await store.call(AgentMemory, request);
      if (request.content === 'secondary memory') persisted.resolve(result);
      if (request.content === 'replacement memory') replacement.resolve(result);
      return result;
    });
    const rejected = Promise.withResolvers();
    const errors = [];
    t.mock.method(console, 'error', (message, error) =>
    {
      errors.push(error.message);
      if (error.message.includes('accessible to the current agent')) rejected.resolve();
    });

    await tempFiles.temp_file_create({ tempFileName: 'source.txt', content: 'persistent attachment' }, contextA);
    assert.deepEqual(await skill.memory_memorize({ key: 'Atlas', value: 'Atlas OCR documentation', tempFileNames: ['source.txt'] }, contextA),
      { status: 'queued' });
    assert.deepEqual(await skill.memory_memorize({ key: 'Broken', value: 'broken memory' }, contextB), { status: 'queued' });
    assert.deepEqual(await skill.memory_memorize({ key: 'Secondary', value: 'secondary memory' }, contextB), { status: 'queued' });
    assert.deepEqual(await skill.memory_remember({ query: 'Atlas', mode: 'lexical' }), []);
    assert.equal(embedding.mock.callCount(), 0);
    agent.memoryEngine.injectEvent({ channel: input.source, stream: contextB.streamId });
    await extracted.promise;
    assert.deepEqual(prepared, ['Atlas OCR documentation']);
    await tempFiles.temp_file_remove({ tempFileName: 'source.txt' }, contextA);
    releasePreparation.resolve();
    const secondary = await persisted.promise;
    assert.deepEqual(prepared, ['Atlas OCR documentation', 'broken memory', 'secondary memory']);
    assert.deepEqual(errors, ['preparation failed']);
    assert.deepEqual(embedding.mock.calls[0].arguments[0].input, ['Description: Atlas OCR documentation']);

    const initialRevision = AgentMemory.getSearchRevision(agentUuid);
    const foreign = await AgentMemory.store({ agentUuid: foreignAgentUuid, title: 'Atlas', content: 'Atlas', description: 'Atlas',
      descriptionEmbedding: [1, 0], embeddingModel: 'memory-model' });
    assert.equal(AgentMemory.getSearchRevision(agentUuid), initialRevision);
    const otherModel = await AgentMemory.store({ agentUuid, title: 'Other model', content: 'Other', description: 'Other',
      descriptionEmbedding: [1, 0, 0], embeddingModel: 'other-model' });
    assert.ok(AgentMemory.getSearchRevision(agentUuid) > initialRevision);
    const [atlas, second] = await skill.memory_remember({ query: 'Atlas' });
    assert.equal(atlas.title, 'Title: Atlas OCR documentation');
    assert.equal(atlas.description, 'Description: Atlas OCR documentation');
    assert.equal(atlas.content, 'Atlas OCR documentation');
    assert.equal(atlas.score, 1);
    assert.equal(atlas.streamUuid, streamA.uuid);
    assert.equal(second.streamUuid, streamB.uuid);
    assert.equal(second.memoryUid, secondary.memoryUid);
    assert.deepEqual((await skill.memory_remember({ query: 'Atlas', mode: 'lexical' })).map(item => item.memoryUid), [atlas.memoryUid]);
    const hybrid = { agentUuid, query: 'Atlas', embedding: [1, 0], embeddingModel: 'memory-model', minimumScore: 0.9,
      limit: 5, mode: 'hybrid', lightweight: true };
    const recalled = [];
    for await (const result of AgentMemory.searchMemories(hybrid)) recalled.push(result);
    assert.deepEqual(recalled.map(({ score, pertinence, ...reference }) => reference), [{ memoryUid: atlas.memoryUid, description: atlas.description }]);
    assert.ok(Math.abs(recalled[0].score - 2 / 61) < 1e-10);
    assert.equal(recalled[0].pertinence, 1);
    for await (const result of AgentMemory.searchMemories({ ...hybrid, query: 'unmatched', embedding: [-1, 0] }))
    {
      assert.fail(`Unexpected hybrid result: ${result.memoryUid}`);
    }
    skill.minimumScore = 0.9;
    assert.deepEqual((await skill.memory_remember({ query: 'Atlas' })).map(item => item.memoryUid), [atlas.memoryUid]);
    assert.deepEqual((await skill.execute('memory_remember', { query: 'Atlas', mode: 'hybrid' })).map(item => item.memoryUid), [atlas.memoryUid]);
    const { score, ...atlasMemory } = atlas;
    assert.deepEqual(await skill.execute('memory_get', { memoryUid: atlas.memoryUid }), atlasMemory);
    await assert.rejects(skill.execute('memory_get', { memoryUid: foreign.memoryUid }), /not found for the current agent/);

    const downloaded = await skill.memory_file_download({ memoryFileUid: atlas.files[0].memoryFileUid }, contextB);
    assert.equal(await tempFiles.temp_file_read({ tempFileName: downloaded.tempFileName }, contextB), 'persistent attachment');

    const mutable = new AgentMemory();
    try
    {
      await mutable.search('"uuid" = $1', [otherModel.memoryUid], { limit: 1 });
      assert.ok(await mutable.next());
      const beforeUpdate = AgentMemory.getSearchRevision(agentUuid);
      mutable.description = 'Updated other model';
      await mutable.save();
      const beforeDelete = AgentMemory.getSearchRevision(agentUuid);
      assert.ok(beforeDelete > beforeUpdate);
      await mutable.delete();
      assert.ok(AgentMemory.getSearchRevision(agentUuid) > beforeDelete);
    }
    finally
    {
      mutable.close();
    }

    const beforeReplacement = AgentMemory.getSearchRevision(agentUuid);
    assert.deepEqual(await skill.memory_memorize({ key: 'Replace', value: 'replacement memory',
      replaceMemoryUids: [atlas.memoryUid, secondary.memoryUid] }, contextB), { status: 'queued' });
    const storedReplacement = await replacement.promise;
    const afterReplacement = AgentMemory.getSearchRevision(agentUuid);
    assert.ok(afterReplacement > beforeReplacement);
    assert.equal((await skill.memory_remember({ query: 'replacement', mode: 'lexical' }))[0].memoryUid, storedReplacement.memoryUid);
    assert.deepEqual(await skill.memory_remember({ query: 'Atlas', mode: 'lexical' }), []);
    assert.deepEqual(await skill.memory_memorize({ key: 'Rejected', value: 'rejected memory',
      replaceMemoryUids: [storedReplacement.memoryUid, foreign.memoryUid] }, contextA), { status: 'queued' });
    await rejected.promise;
    assert.equal(AgentMemory.getSearchRevision(agentUuid), afterReplacement);
    assert.equal(await (async () =>
    {
      const memory = new AgentMemory();
      try
      {
        await memory.search('"uuid" = $1', [foreign.memoryUid]);
        return await memory.next();
      }
      finally
      {
        memory.close();
      }
    })(), true);
    assert.deepEqual(await skill.memory_remember({ query: 'rejected', mode: 'lexical' }), []);
    assert.equal((await skill.memory_remember({ query: 'replacement', mode: 'lexical' }))[0].memoryUid, storedReplacement.memoryUid);

    await assert.rejects(skill.execute('memory_forget', { memoryUid: foreign.memoryUid }), /not found for the current agent/);
    assert.equal((await AgentMemory.getForAgent(foreignAgentUuid, foreign.memoryUid)).memoryUid, foreign.memoryUid);
    const { memoryUid, files: [file] } = await AgentMemory.store({
      agentUuid, streamUuid: streamA.uuid, title: 'Discardable', content: 'Discardable', description: 'Discardable',
      descriptionEmbedding: [1, 0], embeddingModel: 'memory-model', files: [{ name: 'discard.txt', data: Buffer.from('discard') }],
    });
    const beforeForget = AgentMemory.getSearchRevision(agentUuid);
    assert.deepEqual(await skill.execute('memory_forget', { memoryUid: memoryUid.toUpperCase() }, contextB), { status: 'deleted', memoryUid });
    assert.ok(AgentMemory.getSearchRevision(agentUuid) > beforeForget);
    await assert.rejects(skill.execute('memory_get', { memoryUid }), /not found for the current agent/);
    await assert.rejects(skill.execute('memory_forget', { memoryUid }), /not found for the current agent/);
    assert.deepEqual(await skill.memory_remember({ query: 'Discardable', mode: 'lexical' }), []);
    assert.equal((await skill.memory_remember({ query: 'replacement', mode: 'lexical' }))[0].memoryUid, storedReplacement.memoryUid);
    await assert.rejects(skill.memory_file_download({ memoryFileUid: file.memoryFileUid }, contextB), /not found/i);
  }
  finally
  {
    releasePreparation.resolve();
    await agent.stop();
    await DbManager.removeDatabase(database.databaseName);
    if (previousDatabase === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previousDatabase;
  }
});
