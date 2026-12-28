import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { AgentSetting } from '../src/AgentSetting.js';
import { AgentAgent } from '../src/app/db/models/AgentAgent.js';
import { AgentEvent } from '../src/app/db/models/AgentEvent.js';
import { AgentMemory } from '../src/app/db/models/AgentMemory.js';
import { DbQueryAgentConfig } from '../src/app/db/queries/DbQueryAgentConfig.js';
import { MemoryEngine } from '../src/MemoryEngine.js';
import { OpenAIChatCompletion } from '../src/net/client/openai/OpenAIChatCompletion.js';
import { MemorySkill } from '../src/skills/core/MemorySkill.js';

test('consolidates only injected memories asynchronously and reserves overlapping batches across streams', async (t) =>
{
  const analysis = Promise.withResolvers();
  const release = Promise.withResolvers();
  const first = { memoryUid: 'first', description: 'First', version: '1' };
  const second = { memoryUid: 'second', description: 'Second', version: '2' };
  const excluded = { memoryUid: 'excluded', description: 'Unused '.repeat(30), version: '3' };
  t.mock.method(AgentAgent, 'loadShortMemory', async () => []);
  const search = t.mock.method(AgentMemory, 'searchMemories', async function* () { yield* [first, second, excluded]; });
  const load = t.mock.method(AgentMemory, 'loadConsolidationBatch', async (agentUuid, references) =>
    references.map(reference => ({ ...reference, content: `Full ${reference.description}` })));
  const replace = t.mock.method(AgentMemory, 'consolidate', async () => [{
    memoryUids: ['first', 'second'], reference: { memoryUid: 'combined', description: 'Combined', version: '4' },
  }]);
  const inputs = [];
  const corrections = [];
  const engine = new MemoryEngine({
    agentUuid: 'consolidation-agent', estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000, recallMaxTokens: 160,
    embeddingClient: { model: 'memory-model', createEmbeddings: async ({ input }) =>
    {
      inputs.push(input);
      return { embeddings: [[1, 0]] };
    } },
    llm: { async generate({ messages })
    {
      const payload = JSON.parse(messages[1].content);
      if (!Array.isArray(payload)) return { assistant_text: '{"keywords":["notes"]}' };
      if (messages.length === 2)
      {
        analysis.resolve(payload);
        await release.promise;
        return { assistant_text: '{"merges":[{"memoryUids":["first"],"title":"Title","description":"Combined","content":"Full First"}]}' };
      }
      corrections.push(messages[2].content);
      return { assistant_text: JSON.stringify({ merges: [{ memoryUids: ['first', 'second'], title: 'Title', description: 'Combined',
        content: 'Full First and Full Second' }] }) };
    } },
  });
  t.after(async () => { release.resolve(); await engine.stop(); });
  await engine.start();
  for (const stream of ['alpha', 'beta']) engine.scheduleRecall({ type: 'input_message', channel: 'webchat', stream, content: 'notes' }, []);
  await setImmediate();
  assert.equal(load.mock.callCount(), 0);
  const block = engine.getRecallBlock('webchat', 'alpha');
  assert.match(block, /First/);
  assert.match(block, /Second/);
  assert.doesNotMatch(block, /excluded/);
  const payload = await analysis.promise;
  assert.deepEqual(payload.map(({ memoryUid }) => memoryUid), ['second', 'first']);
  assert.match(payload[0].content, /Full Second/);
  assert.equal(engine.getRecallBlock('webchat', 'beta'), block);
  assert.equal(engine.getRecallBlock('webchat', 'alpha'), block);
  assert.equal(load.mock.callCount(), 1);
  assert.equal(replace.mock.callCount(), 0);
  release.resolve();
  await setImmediate();
  assert.equal(search.mock.callCount(), 1);
  assert.equal(corrections.length, 1);
  assert.match(corrections[0], /include at least two memoryUids/);
  assert.deepEqual(inputs, [['notes'], ['Combined']]);
  assert.equal(replace.mock.callCount(), 1);
  assert.ok(engine.getRecallBlock('webchat', 'alpha').includes('<memory uuid="combined">Combined</memory>'));
  assert.doesNotMatch(engine.getRecallBlock('webchat', 'alpha'), /pertinence=/);
  assert.match(engine.getRecallBlock('webchat', 'beta'), /Combined/);
  assert.match(block, /First/);
});

test('leaves all originals untouched when the corrected consolidation plan is still invalid', async (t) =>
{
  const memories = ['first', 'second', 'third', 'fourth'].map(memoryUid =>
    ({ memoryUid, version: '1', description: memoryUid, content: `Full ${memoryUid}` }));
  t.mock.method(AgentAgent, 'loadShortMemory', async () => []);
  t.mock.method(AgentMemory, 'searchMemories', async function* () { yield* memories; });
  t.mock.method(AgentMemory, 'loadConsolidationBatch', async () => memories);
  const replace = t.mock.method(AgentMemory, 'consolidate');
  const report = t.mock.method(console, 'error', () => {});
  const createEmbeddings = t.mock.fn(async () => ({ embeddings: [[1, 0]] }));
  const valid = { memoryUids: ['first', 'second'], title: 'Title', description: 'Combined', content: 'Full First and Full Second' };
  let attempts = 0;
  const engine = new MemoryEngine({
    agentUuid: 'invalid-consolidation-agent', embeddingClient: { model: 'memory-model', createEmbeddings },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000, recallMaxTokens: 1000,
    llm: { async generate({ messages })
    {
      if (!Array.isArray(JSON.parse(messages[1].content))) return { assistant_text: '{"keywords":["notes"]}' };
      attempts++;
      const invalid = attempts === 1 ? { ...valid, memoryUids: ['second', 'third'] }
        : { ...valid, memoryUids: ['third', 'fourth'], content: ' ' };
      return { assistant_text: JSON.stringify({ merges: [valid, invalid] }) };
    } },
  });
  t.after(async () => { await engine.stop(); });
  await engine.start();
  engine.scheduleRecall({ type: 'input_message', channel: 'webchat', stream: 'alpha', content: 'notes' }, []);
  await setImmediate();
  const block = engine.getRecallBlock('webchat', 'alpha');
  await setImmediate();

  assert.equal(attempts, 2);
  assert.equal(createEmbeddings.mock.callCount(), 1);
  assert.equal(replace.mock.callCount(), 0);
  for (const { memoryUid } of memories) assert.ok(block.includes(`uuid="${memoryUid}"`));
  assert.equal(engine.getRecallBlock('webchat', 'alpha'), block);
  assert.equal(report.mock.callCount(), 1);
  assert.match(report.mock.calls[0].arguments[1].message, /merge group 2: provide a non-empty content string/);
});

test('keeps memories on the same topic separate when the LLM finds no duplicate', async (t) =>
{
  const memories = [
    { memoryUid: 'schedule', version: '1', description: 'Orion backups run daily.', content: 'Orion runs a backup every day.' },
    { memoryUid: 'retention', version: '2', description: 'Orion backups expire after 30 days.', content: 'Orion keeps backups for 30 days.' },
  ];
  t.mock.method(AgentAgent, 'loadShortMemory', async () => []);
  t.mock.method(AgentMemory, 'searchMemories', async function* () { yield* memories; });
  t.mock.method(AgentMemory, 'loadConsolidationBatch', async () => memories);
  const replace = t.mock.method(AgentMemory, 'consolidate');
  const embeddingClient = { model: 'memory-model', createEmbeddings: t.mock.fn(async () => ({ embeddings: [[1, 0]] })) };
  let consolidationMessages;
  const engine = new MemoryEngine({
    agentUuid: 'distinct-memories-agent', embeddingClient, estimateTokens: (content) => content.length, maxRetentionMs: 60000,
    maxTokens: 1000, recallMaxTokens: 300,
    llm: { async generate({ messages })
    {
      if (!Array.isArray(JSON.parse(messages[1].content))) return { assistant_text: '{"keywords":["Orion backups"]}' };
      consolidationMessages = messages;
      return { assistant_text: '{"merges":[]}' };
    } },
  });
  t.after(async () => { await engine.stop(); });
  await engine.start();
  engine.scheduleRecall({ type: 'input_message', channel: 'webchat', stream: 'alpha', content: 'Orion backups' }, []);
  await setImmediate();
  const block = engine.getRecallBlock('webchat', 'alpha');
  await setImmediate();

  assert.match(consolidationMessages[0].content, /only reformulations of the same fact in the same context/i);
  assert.match(consolidationMessages[0].content, /keep distinct or complementary facts separate/i);
  assert.match(block, /uuid="schedule"/);
  assert.match(block, /uuid="retention"/);
  assert.equal(engine.getRecallBlock('webchat', 'alpha'), block);
  assert.equal(embeddingClient.createEmbeddings.mock.callCount(), 1);
  assert.equal(replace.mock.callCount(), 0);
});

test('recall discards superseded work, reuses active keywords, and rotates only the current stream references', async (t) =>
{
  const older = Promise.withResolvers();
  const recallInputs = [];
  const searches = [];
  const choices = new Map([
    ['Old', ['Obsolete']], ['Atlas', ['Atlas', 'atlas']], ['Continue', ['ATLAS']], ['Change', ['Boreal']],
    ['Both', ['Atlas', 'Cedar']], ['Done', []],
  ]);
  t.mock.method(AgentAgent, 'loadShortMemory', async () => []);
  t.mock.method(AgentMemory, 'searchMemories', async function* (options)
  {
    searches.push(options);
    const descriptions = { Atlas: 'Atlas & <science>', Boreal: 'Boreal', Cedar: 'Cedar' };
    const pertinence = { Atlas: 0.47413034782610053, Boreal: 0.82, Cedar: 0.73 };
    yield { memoryUid: options.query, description: descriptions[options.query], score: 0.03, pertinence: pertinence[options.query] };
  });
  const engine = new MemoryEngine({
    agentUuid: 'recall-agent', embeddingClient: { model: 'model', createEmbeddings: async () => ({ embeddings: [[1, 0]] }) },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000, recallMaxTokens: 200, recallMaxRecentMessages: 2,
    llm: { async generate({ messages, temperature, response_format: responseFormat, signal })
    {
      assert.equal(temperature, 0.25);
      assert.deepEqual(responseFormat, { type: 'json_object' });
      assert.ok(signal instanceof AbortSignal);
      if (messages.length === 3) return { assistant_text: '{"fact":null}' };
      const input = JSON.parse(messages[1].content);
      recallInputs.push(input);
      const content = input.recentMessages.at(-1).content;
      if (content === 'Old') await older.promise;
      return { assistant_text: JSON.stringify({ keywords: choices.get(content) }) };
    } },
  });
  t.mock.method(engine, 'getModelCallOptions', () => ({ temperature: 0.25 }));
  t.after(async () => { older.resolve(); await engine.stop(); });
  await engine.start();
  const agent = new Agent();
  agent.memoryEngine = engine;
  const matrix = new AgentInput({ source: 'matrix' });
  const webchat = new AgentInput({ source: 'webchat' });
  const inject = (content, channel = 'matrix') => engine.injectEvent({ type: 'input_message', channel, stream: 'room', content },
    [{ content: 'Omitted' }, { author: { name: 'Alice' }, content: 'Previous' }]);
  const memoryContext = async (input) => (await agent.getContext('room', [], input)).memoryMessage?.content;

  inject('Old');
  await setImmediate();
  inject('Atlas');
  assert.equal(await memoryContext(matrix), undefined);
  older.resolve();
  await setImmediate();
  assert.deepEqual(recallInputs[1], { recentMessages: [{ author: 'Alice', content: 'Previous' }, { content: 'Atlas' }], activeKeywords: [] });
  assert.deepEqual(searches.map(({ query }) => query), ['Atlas']);
  assert.deepEqual(searches[0], { mode: 'hybrid', requireSemanticMinimum: true, lightweight: true, includeVersion: true, agentUuid: 'recall-agent', query: 'Atlas', embedding: [1, 0],
    embeddingModel: 'model', minimumScore: 0.45, limit: 5 });
  assert.match(await memoryContext(matrix), /<memory>\n  <long_term_index scope="current_stream">\n    <memory uuid="Atlas" pertinence="0.474">Atlas &amp; &lt;science&gt;/);
  assert.equal(await memoryContext(webchat), undefined);

  inject('Continue');
  await setImmediate();
  assert.deepEqual(recallInputs.at(-1).activeKeywords, ['Atlas']);
  assert.equal(searches.length, 1);
  inject('Change');
  await setImmediate();
  assert.match(engine.getRecallBlock('matrix', 'room'), /uuid="Atlas"[\s\S]*uuid="Boreal"/);
  inject('Both');
  await setImmediate();
  assert.doesNotMatch(engine.getRecallBlock('matrix', 'room'), /Boreal/);
  assert.match(engine.getRecallBlock('matrix', 'room'), /uuid="Atlas"[\s\S]*uuid="Cedar"/);
  inject('Done');
  inject('Atlas', 'webchat');
  await setImmediate();
  assert.match(engine.getRecallBlock('matrix', 'room'), /uuid="Cedar"/);
  assert.match(engine.getRecallBlock('webchat', 'room'), /uuid="Atlas"/);
  assert.deepEqual(searches.map(({ query }) => query), ['Atlas', 'Boreal', 'Cedar']);
  assert.deepEqual(engine.getMemoryBlocks(), []);

  const remove = t.mock.method(AgentMemory, 'deleteForAgent', async () => 'Atlas');
  assert.deepEqual(await engine.forgetLongTermMemory('ATLAS'), { status: 'deleted', memoryUid: 'Atlas' });
  assert.deepEqual(remove.mock.calls[0].arguments, ['recall-agent', 'ATLAS']);
  assert.doesNotMatch(engine.getRecallBlock('matrix', 'room'), /uuid="Atlas"/);
  assert.match(engine.getRecallBlock('matrix', 'room'), /uuid="Cedar"/);
  assert.equal(engine.getRecallBlock('webchat', 'room'), undefined);
});

test('recall cache keeps empty results, rotates FIFO, and invalidates without rewriting stream blocks', async (t) =>
{
  const searches = [];
  let revision = 0;
  t.mock.method(AgentAgent, 'loadShortMemory', async () => []);
  t.mock.method(AgentMemory, 'getSearchRevision', () => revision);
  t.mock.method(AgentMemory, 'searchMemories', async function* ({ query })
  {
    searches.push(query);
    if (query !== 'Empty') yield { memoryUid: query, description: `Version ${revision}`, score: 0.03, pertinence: 0.8 + revision / 10 };
  });
  const engine = new MemoryEngine({
    agentUuid: 'recall-cache', embeddingClient: { model: 'model', createEmbeddings: async () => ({ embeddings: [[1, 0]] }) },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000, recallCacheMaxEntries: 2,
    llm: { async generate({ messages })
    {
      const response = messages.length === 3 ? { fact: null } : { keywords: [JSON.parse(messages[1].content).recentMessages.at(-1).content] };
      return { assistant_text: JSON.stringify(response) };
    } },
  });
  t.after(() => engine.stop());
  await engine.start();
  const inject = async (stream, content) =>
  {
    engine.injectEvent({ type: 'input_message', channel: 'matrix', stream, content });
    await setImmediate();
  };

  await inject('first', 'Empty');
  await inject('first', 'Atlas');
  await inject('second', 'Empty');
  assert.equal(engine.getRecallBlock('matrix', 'second'), undefined);
  await inject('third', 'Boreal');
  await inject('fourth', 'Empty');
  assert.deepEqual(searches, ['Empty', 'Atlas', 'Boreal', 'Empty']);
  const oldBlock = engine.getRecallBlock('matrix', 'first');
  assert.match(oldBlock, /uuid="Atlas" pertinence="0.800"/);
  revision++;
  await inject('fifth', 'Boreal');
  assert.equal(engine.getRecallBlock('matrix', 'first'), oldBlock);
  assert.match(engine.getRecallBlock('matrix', 'fifth'), /uuid="Boreal" pertinence="0.900">Version 1/);
  assert.deepEqual(searches, ['Empty', 'Atlas', 'Boreal', 'Empty', 'Boreal']);
});

test('MemoryEngine waits for events, processes FIFO asynchronously, and caches isolated XML blocks', async (t) =>
{
  const firstResponse = Promise.withResolvers();
  const calls = [];
  const options = {
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 10000, maxRecentEvents: 2, maxRecentTokens: 45,
  };
  const engine = new MemoryEngine({ ...options, llm: {
    async generate(options)
    {
      const { messages, response_format: responseFormat, reasoning_effort: reasoningEffort, allowed_openai_params: allowedParams } = options;
      const context = JSON.parse(messages[1].content);
      const target = JSON.parse(messages[2].content);
      assert.deepEqual(messages.map(({ role }) => role), ['system', 'user', 'user']);
      assert.deepEqual(Object.keys(context), ['shortTermMemory', 'recentEvents']);
      assert.deepEqual(Object.keys(target), ['event']);
      assert.match(messages[0].content.trimStart(), /^You are a dedicated memory engine\b/);
      assert.deepEqual(responseFormat, { type: 'json_object' });
      assert.equal(reasoningEffort, 'none');
      assert.deepEqual(allowedParams, ['reasoning_effort']);
      assert.ok(!Object.hasOwn(options, 'tools'));
      assert.ok(!Object.hasOwn(options, 'tool_choice'));
      calls.push({ ...context, ...target });
      if (calls.length === 1)
      {
        const fact = await firstResponse.promise;
        return { assistant_text: `\`\`\`json\n${JSON.stringify({ fact }, null, 2)}\n\`\`\`` };
      }
      return { assistant_text: '{"fact":null}' };
    },
  } });
  const otherEngine = new MemoryEngine({ ...options, llm: engine.llm });
  engine.start();
  otherEngine.start();
  const empty = engine.getMemoryBlocks();
  await setImmediate();
  assert.equal(calls.length, 0);

  const first = { type: 'input_message', channel: 'matrix&', stream: 'first"', author: 'Bruno', text: 'Research' };
  const second = { type: 'output_message', channel: 'webchat', stream: 'second', author: 'Smith', text: 'Done' };
  assert.equal(engine.injectEvent(first), undefined);
  const recentEvents = [{ text: 'Outside the limit' }, { text: 'Too long to retain alongside the latest event' }, { text: 'Newest' }];
  const loadHistory = t.mock.fn(async (limit) =>
  {
    assert.equal(limit, 2);
    return recentEvents;
  });
  engine.injectEvent(second, loadHistory);
  assert.equal(calls.length, 0);
  await setImmediate();
  assert.deepEqual(calls.map(({ event }) => event), [{ ...first, topic: 'unknown topic' }]);
  assert.equal(loadHistory.mock.callCount(), 0);
  assert.equal(calls[0].shortTermMemory, '<short_term>\n</short_term>');
  assert.strictEqual(engine.getMemoryBlocks(), empty);

  firstResponse.resolve('Bruno requested <research>.\nUse A & B in C:\\Dev\\AgentSmith.');
  await setImmediate();
  assert.deepEqual(calls.map(({ event }) => event), [
    { ...first, topic: 'unknown topic' },
    { ...second, topic: 'unknown topic' },
  ]);
  assert.deepEqual(calls[1].recentEvents, [recentEvents.at(-1)]);
  const cached = engine.getMemoryBlocks();
  assert.equal(calls[1].shortTermMemory, cached[0]);
  assert.match(cached[0], /datetime="[^"]+Z" channel="matrix&amp;" stream="first&quot;" topic="unknown topic"/);
  assert.ok(cached[0].includes('Bruno requested &lt;research&gt;.\nUse A &amp; B in C:\\Dev\\AgentSmith.'));
  assert.deepEqual(otherEngine.getMemoryBlocks(), empty);
  await setImmediate();
  assert.equal(calls.length, 2);
  assert.strictEqual(engine.getMemoryBlocks(), cached);
  await engine.stop();
  await otherEngine.stop();
});

test('MemoryEngine reads its limits and rereads its model and provider settings on each event', async (t) =>
{
  const values = new Map([
    ['AGENT_OPENAI_URL', 'https://primary.example.test/'],
    ['AGENT_OPENAI_KEY', 'primary-key'],
    ['AGENT_OPENAI_MODEL', 'primary-model'],
    ['AGENT_MEMORY_MODEL_URL', 'https://memory.example.test/'],
    ['AGENT_MEMORY_MODEL_KEY', 'memory-key'],
    ['AGENT_MEMORY_MODEL_NAME', 'memory-model'],
    ['AGENT_MEMORY_MAX_TOKENS', 900],
    ['AGENT_MEMORY_RECALL_RESULT_LIMIT', 3],
  ]);
  const query = t.mock.method(DbQueryAgentConfig.prototype, 'list', async (_uuid, keys) => keys.filter(key => values.has(key))
    .map(key => ({ key, value: values.get(key), source: 'agent' })));
  const requests = [];
  const report = t.mock.method(console, 'error', () => {});
  t.mock.method(OpenAIChatCompletion.prototype, 'generate', async function ()
  {
    requests.push([this.url, this.apiKey, this.request.model]);
    return { assistant_text: '{"fact":null}' };
  });
  const settings = new AgentSetting({ agentUuid: 'agent-uuid', env: {} });
  const agent = new Agent(await settings.prepare());
  const loadMemory = t.mock.method(AgentAgent, 'loadShortMemory', async () => []);
  const engine = agent.createMemoryEngine();
  assert.equal(engine.settings, settings);
  assert.equal(engine.llm, undefined);
  assert.equal(engine.maxTokens, 900);
  assert.equal(engine.recallResultLimit, 3);
  await engine.start();
  assert.deepEqual(loadMemory.mock.calls[0].arguments, ['agent-uuid']);
  t.after(() => engine.stop());
  const sendEvent = async () =>
  {
    engine.injectEvent({ type: 'output_message', channel: 'webchat', stream: 'demo', text: 'Remember this' });
    await setImmediate();
  };

  await sendEvent();
  values.set('AGENT_MEMORY_MODEL_URL', 'https://other-memory.example.test/');
  values.set('AGENT_MEMORY_MODEL_KEY', 'other-memory-key');
  values.set('AGENT_MEMORY_MODEL_NAME', 'other-memory-model');
  values.set('AGENT_MEMORY_MAX_TOKENS', 600);
  values.set('AGENT_MEMORY_RECALL_RESULT_LIMIT', 2);
  await sendEvent();
  assert.equal(engine.maxTokens, 600);
  assert.equal(engine.recallResultLimit, 2);
  values.set('AGENT_MEMORY_MODEL_URL', 'https://local.example.test/');
  values.delete('AGENT_MEMORY_MODEL_KEY');
  values.set('AGENT_MEMORY_MODEL_NAME', 'local-model');
  await sendEvent();
  values.delete('AGENT_MEMORY_MODEL_NAME');
  await sendEvent();

  assert.deepEqual(requests, [
    ['https://memory.example.test/', 'memory-key', 'memory-model'],
    ['https://other-memory.example.test/', 'other-memory-key', 'other-memory-model'],
    ['https://local.example.test/', undefined, 'local-model'],
  ]);
  const memoryKeys = ['AGENT_MEMORY_MODEL_URL', 'AGENT_MEMORY_MODEL_KEY', 'AGENT_MEMORY_MODEL_NAME'];
  assert.deepEqual(query.mock.calls.map(call => call.arguments[1]).filter(keys => keys.includes(memoryKeys[0])),
    [memoryKeys, memoryKeys, memoryKeys, memoryKeys]);
  assert.equal(report.mock.callCount(), 1);
  assert.match(report.mock.calls[0].arguments[1].message, /requires AGENT_MEMORY_MODEL_URL and AGENT_MEMORY_MODEL_NAME/);
});

test('MemoryEngine evicts the oldest facts by token budget and expires facts only on new events', async (t) =>
{
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-08T13:00:00Z') });
  const calls = [];
  const batches = [];
  const engine = new MemoryEngine({
    llm: {
      async generate({ messages })
      {
        if (messages.length === 2)
        {
          batches.push(JSON.parse(messages[1].content).outgoing);
          return { assistant_text: '{"keep":[]}' };
        }
        const input = { ...JSON.parse(messages[1].content), ...JSON.parse(messages[2].content) };
        calls.push(input);
        return { assistant_text: JSON.stringify({ fact: input.event.content }) };
      },
    },
    estimateTokens: (content) => content.length,
    maxRetentionMs: 1000,
    maxTokens: 330,
  });
  t.after(() => engine.stop());
  engine.start();

  for (const content of ['First fact', 'Second fact', 'Third fact'])
  {
    engine.injectEvent({ channel: 'matrix', stream: 'room', content });
    await setImmediate();
    t.mock.timers.tick(100);
  }

  const beforeExpiry = engine.getMemoryBlocks();
  assert.match(beforeExpiry[0], /Second fact[\s\S]*Third fact/);
  assert.doesNotMatch(beforeExpiry[0], /First fact/);
  assert.ok(`<memory>\n${beforeExpiry[0]}\n</memory>`.length <= engine.maxTokens);
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.equal(calls.length, 3);
  assert.strictEqual(engine.getMemoryBlocks(), beforeExpiry);

  engine.injectEvent({ channel: 'webchat', stream: 'other', content: null });
  await setImmediate();
  assert.doesNotMatch(calls[3].shortTermMemory, /Second fact|Third fact/);
  assert.deepEqual(engine.getMemoryBlocks(), []);
  assert.deepEqual(batches.map(batch => batch.length), [1, 2]);

  engine.maxTokens = 1;
  const empty = engine.getMemoryBlocks();
  engine.injectEvent({ channel: 'matrix', stream: 'room', content: 'Too large' });
  await setImmediate();
  assert.strictEqual(engine.getMemoryBlocks(), empty);
});

test('MemoryEngine resolves missing topics for every retained stream when processing events', async (t) =>
{
  const now = Date.parse('2026-12-08T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const oldFact = {
    createdAt: now - 1000,
    xml: '  <fact datetime="old" channel="webchat" stream="room&amp;one">Old fact</fact>',
  };
  const untouchedFact = {
    createdAt: now - 900,
    xml: '  <fact datetime="old" channel="matrix" stream="other">Untouched</fact>',
  };
  const existingFact = {
    createdAt: now - 800,
    xml: '  <fact datetime="old" channel="webchat" stream="room&amp;one" topic="Original topic">Existing</fact>',
    channel: 'webchat', stream: 'room&one', topic: 'Original topic',
  };
  const snapshot = [oldFact, untouchedFact, existingFact];
  const save = t.mock.method(AgentAgent, 'saveShortMemory', async () => {});
  t.mock.method(AgentAgent, 'loadShortMemory', async () => snapshot);
  const eventInputs = [];
  const agent = new Agent();
  const input = new AgentInput({ source: 'webchat' });
  input.getStreamTopic = async (streamId) =>
  {
    assert.equal(streamId, 'room&one');
    return 'Current "topic" & context';
  };
  agent.registerInput(input);
  const engine = new MemoryEngine({
    agent, agentUuid: 'topic-agent', llm: { generate: async ({ messages }) =>
    {
      if (messages.length === 2) return { assistant_text: '{"keep":[]}' };
      eventInputs.push(JSON.parse(messages[2].content).event);
      return { assistant_text: '{"fact":"New fact"}' };
    } },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 10000,
  });
  t.after(() => engine.stop());
  await engine.start();
  assert.match(engine.getMemoryBlocks()[0], /<fact datetime="old" channel="webchat" stream="room&amp;one">Old fact<\/fact>/);

  engine.injectEvent({ channel: 'webchat', stream: 'room&one', content: 'Request' });
  await setImmediate();

  assert.equal(eventInputs[0].topic, 'Current "topic" & context');
  const blocks = engine.getMemoryBlocks();
  assert.match(blocks[0], /stream="room&amp;one" topic="Current &quot;topic&quot; &amp; context">Old fact/);
  assert.match(blocks[0], /topic="Original topic">Existing/);
  assert.match(blocks[0], /channel="matrix" stream="other" topic="unknown topic">Untouched/);
  assert.match(blocks[0], /topic="Current &quot;topic&quot; &amp; context">New fact/);
  assert.equal(save.mock.callCount(), 1);
  const persisted = save.mock.calls[0].arguments[1];
  assert.equal(persisted[0].topic, 'Current "topic" & context');
  assert.equal(persisted[1].topic, 'unknown topic');
  assert.equal(persisted[2].topic, 'Original topic');

  input.getStreamTopic = async () => 'Renamed topic';
  engine.injectEvent({ channel: 'webchat', stream: 'room&one', content: 'Another request' });
  await setImmediate();
  const laterBlocks = engine.getMemoryBlocks();
  assert.match(laterBlocks[0], /topic="Current &quot;topic&quot; &amp; context">Old fact/);
  assert.match(laterBlocks[0], /topic="Original topic">Existing/);
  assert.match(laterBlocks[0], /topic="Renamed topic">New fact/);
});

test('MemoryEngine supplies the recorded topic as context for general long-term memories', async (t) =>
{
  const agent = new Agent();
  agent.eventManager = { resolveStream: async () => ({ uuid: 'stream-uuid' }) };
  t.mock.method(AgentAgent, 'loadShortMemory', async () => []);
  const generate = t.mock.fn(async () => ({ assistant_text: '{"title":"Orion","description":"General Orion memory"}' }));
  const store = t.mock.method(AgentMemory, 'store', async () => ({}));
  const search = t.mock.method(AgentMemory.prototype, 'search', async () => {});
  t.mock.method(AgentMemory.prototype, 'next', async () => false);
  t.mock.method(AgentMemory.prototype, 'close', () => {});
  const engine = new MemoryEngine({
    agent, agentUuid: 'long-term-topic-agent', llm: { generate },
    embeddingClient: { model: 'memory-model', createEmbeddings: async () => ({ embeddings: [[1, 0]] }) },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000,
  });
  t.after(() => engine.stop());
  engine.start();
  engine.enqueueLongTermMemory({ fact: {
    xml: '  <fact channel="webchat" stream="room" topic="Orion &amp; Research">The bug is fixed.</fact>',
  } });
  await setImmediate();

  const [{ messages }] = generate.mock.calls[0].arguments;
  assert.match(messages[0].content, /self-contained description/);
  assert.match(messages[0].content, /Resolve vague references/);
  assert.match(messages[0].content, /Do not turn a temporary conversation topic into an enduring fact/);
  assert.deepEqual(JSON.parse(messages[1].content), {
    content: 'The bug is fixed.',
    context: { channel: 'webchat', stream: 'room', topic: 'Orion & Research' },
  });
  assert.equal(store.mock.callCount(), 1);
  assert.equal(store.mock.calls[0].arguments[0].streamUuid, 'stream-uuid');
  assert.equal(search.mock.callCount(), 1);
});

test('MemoryEngine ignores null-like fact responses instead of storing empty memories', async (t) =>
{
  const responses = [null, 'null', ' NULL ', 'undefined', 'none'];
  const engine = new MemoryEngine({
    llm: { generate: async () => ({ assistant_text: JSON.stringify({ fact: responses.shift() }) }) },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000,
  });
  t.after(() => engine.stop());
  engine.start();

  for (let index = 0; index < 5; index++)
  {
    engine.injectEvent({ channel: 'webchat', stream: 'room', content: `Request ${index}` });
    await setImmediate();
  }

  assert.deepEqual(engine.getMemoryBlocks(), []);
});

test('MemoryEngine uses unknown topic when resolution fails without losing existing facts', async (t) =>
{
  const agent = new Agent();
  const input = new AgentInput({ source: 'webchat' });
  input.getStreamTopic = async () => { throw new Error('Unavailable'); };
  agent.registerInput(input);
  t.mock.method(console, 'warn', () => {});
  const engine = new MemoryEngine({
    agent,
    llm: { generate: async () => ({ assistant_text: '{"fact":"Retained"}' }) },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000,
  });
  t.after(() => engine.stop());
  engine.start();
  engine.injectEvent({ channel: 'webchat', stream: 'room', content: 'Request' });
  await setImmediate();
  assert.match(engine.getMemoryBlocks()[0], /topic="unknown topic">Retained/);
});

test('MemoryEngine restores and trims snapshots before processing queued events', async (t) =>
{
  const now = Date.parse('2026-12-08T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const pendingLoad = Promise.withResolvers();
  const expired = { createdAt: now - 1000, xml: '  <fact>Expired</fact>' };
  const oversized = { createdAt: now - 500, xml: `  <fact>${'x'.repeat(250)}</fact>` };
  const retained = { createdAt: now - 100, xml: '  <fact datetime="original" channel="matrix" stream="room">Retained</fact>' };
  const enrichedRetained = {
    ...retained, channel: 'matrix', stream: 'room', topic: 'unknown topic',
    xml: '  <fact datetime="original" channel="matrix" stream="room" topic="unknown topic">Retained</fact>',
  };
  const agentUuid = '7b18ea6b-5233-434f-9016-372c3a85d255';
  const load = t.mock.method(AgentAgent, 'loadShortMemory', () => pendingLoad.promise);
  const save = t.mock.method(AgentAgent, 'saveShortMemory', async () => {});
  const generate = t.mock.fn(async ({ messages }) =>
  {
    if (messages.length === 2) return { assistant_text: '{"keep":[]}' };
    const { shortTermMemory } = JSON.parse(messages[1].content);
    const { event } = JSON.parse(messages[2].content);
    if (event.content === 'New fact') assert.match(shortTermMemory, /Retained/);
    return { assistant_text: JSON.stringify({ fact: event.content }) };
  });
  const engine = new MemoryEngine({
    llm: { generate }, estimateTokens: (content) => content.length, maxRetentionMs: 1000, maxTokens: 250, agentUuid,
  });
  t.after(() => engine.stop());

  const startup = engine.start();
  engine.injectEvent({ channel: 'webchat', stream: 'other', content: 'New fact' });
  assert.deepEqual(engine.getMemoryBlocks(), []);
  assert.equal(generate.mock.callCount(), 0);
  pendingLoad.resolve([expired, oversized, retained]);
  await startup;
  await setImmediate();
  assert.deepEqual(load.mock.calls[0].arguments, [agentUuid]);
  assert.deepEqual(save.mock.calls[0].arguments, [agentUuid, [retained]]);
  const [restored, added] = save.mock.calls[1].arguments[1];
  assert.deepEqual(restored, enrichedRetained);
  assert.deepEqual(added, {
    createdAt: now,
    xml: `  <fact datetime="${new Date(now).toISOString()}" channel="webchat" stream="other" topic="unknown topic">New fact</fact>`,
    text: 'New fact', channel: 'webchat', stream: 'other', topic: 'unknown topic',
  });
  engine.injectEvent({ channel: 'webchat', stream: 'other', content: null });
  await setImmediate();
  assert.equal(save.mock.callCount(), 3);
  t.mock.timers.tick(1000);
  engine.injectEvent({ channel: 'webchat', stream: 'other', content: null });
  await setImmediate();
  assert.deepEqual(save.mock.calls[3].arguments, [agentUuid, []]);
  assert.deepEqual(engine.getMemoryBlocks(), []);
});

test('MemoryEngine persists promotions, retries failed filters, and queues permanent facts', async (t) =>
{
  const now = Date.parse('2026-12-08T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const durable = { createdAt: now - 100, xml: '  <fact>Stable preference</fact>' };
  const duplicate = { ...durable, createdAt: now - 99 };
  const transient = { createdAt: now - 98, xml: '  <fact>Temporary task</fact>' };
  let snapshot = [durable, duplicate, transient];
  t.mock.method(AgentAgent, 'loadShortMemory', async () => snapshot);
  t.mock.method(AgentAgent, 'saveShortMemory', async (agentUuid, value) => { snapshot = value; });
  const errors = t.mock.method(console, 'error', () => {});
  const maintenanceErrors = () => errors.mock.calls.filter(({ arguments: args }) => args[0] === '[MemoryEngine] Failed to maintain memory:');
  const filterCalls = [];
  const llm = {
    async generate({ messages })
    {
      const { outgoing } = JSON.parse(messages[1].content);
      if (!outgoing) return { assistant_text: '{"fact":null}' };
      filterCalls.push(outgoing);
      assert.match(messages[0].content, /Copy only the numeric integer ids from outgoing/);
      if (messages[0].content.includes('short-term facts'))
      {
        assert.equal(outgoing.length, 3);
        if (filterCalls.length === 1) return { assistant_text: '{"keep":[99]}' };
        if (filterCalls.length === 2)
        {
          assert.match(messages[2].content, /integer ids from 0 to 2/);
          return { assistant_text: '{"keep":[99]}' };
        }
        return { assistant_text: '{"keep":[0,1]}' };
      }
      assert.match(messages[0].content, /deserve permanent memory/);
      assert.deepEqual(outgoing, [{ id: 0, fact: durable.xml }]);
      if (messages.length === 2) return { assistant_text: '{"keep":[0,2]}' };
      assert.match(messages[2].content, /integer ids from 0 to 0/);
      return { assistant_text: '{"keep":[0,0]}' };
    },
  };
  const agent = new Agent();
  const engine = new MemoryEngine({
    agent, llm, estimateTokens: content => content.length, agentUuid: 'test-agent', maxRetentionMs: 50, maxTokens: 250,
    mediumMaxRetentionMs: 1000, mediumMaxTokens: 250,
  });
  const enqueue = t.mock.method(engine, 'enqueueLongTermMemory', () => ({ status: 'queued' }));
  t.after(() => engine.stop());
  await engine.start();
  await setImmediate();
  assert.deepEqual(snapshot, [durable, duplicate, transient]);
  assert.match(maintenanceErrors()[0].arguments[1].message, /Invalid memory filter selection/);
  engine.injectEvent({ channel: 'matrix', stream: 'room' });
  await setImmediate();
  assert.deepEqual(snapshot, { shortTerm: [], mediumTerm: [{ ...durable, createdAt: now }] });
  assert.deepEqual(engine.getMemoryBlocks(), [`<medium_term>\n${durable.xml}\n</medium_term>`]);
  t.mock.timers.tick(1000);
  engine.injectEvent({ channel: 'matrix', stream: 'room' });
  await setImmediate();
  assert.deepEqual(snapshot, []);
  assert.deepEqual(enqueue.mock.calls[0].arguments, [{ fact: { ...durable, createdAt: now } }]);
  assert.equal(filterCalls.length, 5);
  assert.equal(maintenanceErrors().length, 1);
  assert.equal(enqueue.mock.callCount(), 1);
  assert.deepEqual(engine.getMemoryBlocks(), []);
});

test('MemoryEngine filters medium-term overflow immediately after a short-term promotion', async (t) =>
{
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  const oldFact = { createdAt: now - 10, xml: '  <fact>Older medium-term fact</fact>' };
  const newFact = { createdAt: now - 100, xml: '  <fact>Promoted short-term fact</fact>' };
  const recentFact = { createdAt: now, xml: '  <fact>Retained short-term fact</fact>' };
  t.mock.method(AgentAgent, 'loadShortMemory', async () => ({ shortTerm: [newFact, recentFact], mediumTerm: [oldFact] }));
  t.mock.method(AgentAgent, 'saveShortMemory', async () => {});
  const generate = t.mock.fn(async () => ({ assistant_text: '{"keep":[0]}' }));
  const agent = new Agent();
  const engine = new MemoryEngine({
    agent, agentUuid: 'test-agent', llm: { generate }, estimateTokens: content => content.length,
    maxRetentionMs: 50, maxTokens: 250, mediumMaxRetentionMs: 60000, mediumMaxTokens: 100,
  });
  const enqueue = t.mock.method(engine, 'enqueueLongTermMemory', () => ({ status: 'queued' }));
  t.after(() => engine.stop());
  await engine.start();
  await setImmediate();

  assert.equal(generate.mock.callCount(), 2);
  assert.deepEqual(enqueue.mock.calls[0].arguments, [{ fact: oldFact }]);
  assert.deepEqual(engine.getMemoryBlocks(), [
    `<medium_term>\n${newFact.xml}\n</medium_term>`,
    `<short_term>\n${recentFact.xml}\n</short_term>`,
  ]);
});

test('Agent clears persisted short memory before processing events when the startup flag is enabled', async (t) =>
{
  const flag = 'AGENT_MEMORY_RESET_ON_START';
  const previous = process.env[flag];
  process.env[flag] = '1';
  t.after(() =>
  {
    if (previous === undefined) delete process.env[flag];
    else process.env[flag] = previous;
  });

  const agent = new Agent();
  const eventManager = agent.createEventManager();
  eventManager.agentUuid = 'test-agent';
  t.mock.method(eventManager, 'load', async () => {});
  t.mock.method(agent, 'createEventManager', () => eventManager);
  const engine = new MemoryEngine({
    agentUuid: eventManager.agentUuid, estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 1000,
    llm: { generate: t.mock.fn(async () => ({ assistant_text: '{"fact":null}' })) },
  });
  t.mock.method(agent, 'createMemoryEngine', () => engine);
  t.mock.method(AgentAgent, 'loadShortMemory', async () => [{ createdAt: Date.now(), xml: '  <fact>Previous fact</fact>' }]);
  const save = t.mock.method(AgentAgent, 'saveShortMemory', async () => {});
  t.after(() => agent.stop());
  engine.injectEvent({ channel: 'webchat', stream: 'room', content: 'New message' });

  await agent.start();
  await setImmediate();

  assert.deepEqual(save.mock.calls.map(({ arguments: args }) => args), [['test-agent', []]]);
  assert.deepEqual(engine.getMemoryBlocks(), []);
  const [{ messages }] = engine.llm.generate.mock.calls[0].arguments;
  assert.equal(JSON.parse(messages[1].content).shortTermMemory, '<short_term>\n</short_term>');
});

test('Agent creates memory at startup and estimates its token usage with the main client ratio', async (t) =>
{
  const agent = new Agent({
    openAIUrl: 'https://agent.example/', openAIKey: 'agent-key', openAIModel: 'agent-model', maxContextSize: 10000,
  });
  const eventManager = agent.createEventManager();
  t.mock.method(eventManager, 'load', async () => {});
  t.mock.method(agent, 'createEventManager', () => eventManager);
  await agent.start();
  t.after(() => agent.stop());
  const engine = agent.memoryEngine;
  assert.equal(engine.maxRetentionMs, 604800000);
  assert.equal(engine.maxTokens, 500);
  assert.equal(engine.mediumMaxRetentionMs, 2592000000);
  assert.equal(engine.mediumMaxTokens, 500);
  assert.equal(engine.maxRecentEvents, 10);
  assert.strictEqual(engine.settings, agent.settings);
  assert.equal(engine.llm, undefined);

  const content = '<memory><short_term>Test fact</short_term></memory>';
  const options = { input: [{ role: 'user', content }] };
  const serialized = agent.openAIClient.serializeContextForTokenEstimate(agent.openAIClient.buildRequest(options));
  const initial = engine.estimateTokens(content);
  agent.openAIClient.updateAverageCharsPerTokenFromUsage(agent.openAIClient.buildRequest(options), { usage: { prompt_tokens: 7 } });
  assert.equal(engine.estimateTokens(content), Math.ceil(serialized.length / agent.openAIClient.averageCharsPerToken));
  assert.notEqual(engine.estimateTokens(content), initial);
});

test('Agent can opt out of automatic memory through its factory', async (t) =>
{
  const agent = new Agent();
  const eventManager = agent.createEventManager();
  const input = new AgentInput({ source: 'matrix' }).addStream('room');
  input.start = async () => {};
  agent.registerInput(input);
  t.mock.method(eventManager, 'load', async () => {});
  t.mock.method(eventManager, 'resolveStream', async () => ({ uuid: 'stream-uuid' }));
  const getEvents = t.mock.method(eventManager, 'getEvents', async () => []);
  t.mock.method(AgentEvent.prototype, 'save', async () => {});
  t.mock.method(agent, 'createEventManager', () => eventManager);
  const factory = t.mock.method(agent, 'createMemoryEngine', () => null);

  await agent.start();
  t.after(() => agent.stop());
  assert.equal(factory.mock.callCount(), 1);
  assert.equal(agent.memoryEngine, null);
  await eventManager.push({ type: 'input_message', source: 'matrix', streamId: 'room', data: 'Request' });
  const { userPrompt } = await agent.getContext('room', []);
  assert.equal(getEvents.mock.callCount(), 0);
  assert.equal(userPrompt.length, 2);
  assert.match(userPrompt[0].content, /<runtime_protocol>/);
  assert.match(userPrompt[1].content, /\n<runtime_state>/);
});

test('delegated tasks cannot read or feed shared memory, unlike conversations and calendar runs', async (t) =>
{
  const agent = new Agent();
  const eventManager = agent.createEventManager();
  agent.eventManager = eventManager;
  const task = new AgentInput({ source: 'task' }).addStream('child');
  const webchat = new AgentInput({ source: 'webchat' }).addStream('parent');
  const calendar = new AgentInput({ source: 'calendar' }).addStream('calendar-run');
  for (const input of [task, webchat, calendar]) agent.registerInput(input);
  const skill = new MemorySkill({ apiKey: 'test-key', model: 'memory-model' });
  agent.registerSkill(skill);
  const recall = t.mock.fn(() => '<long_term_memory_index>Recall</long_term_memory_index>');
  const injectEvent = t.mock.fn();
  const scheduleRecall = t.mock.fn();
  agent.memoryEngine = { getMemoryBlocks: () => ['<short_term>Shared fact</short_term>'], getRecallBlock: recall, injectEvent, scheduleRecall };
  t.mock.method(agent, 'buildEndContextPrompt', async () => '');
  t.mock.method(eventManager, 'resolveStream', async () => ({ uuid: 'stream-uuid' }));
  const save = t.mock.method(AgentEvent.prototype, 'save', async function () { this.sequence = '1'; });

  const delegatedContext = [{ role: 'user', content: 'Explicit background from the parent' }];
  const child = await agent.getContext('child', delegatedContext, task);
  assert.deepEqual(child.userPrompt[0], delegatedContext[0]);
  assert.equal(child.memoryMessage, null);
  assert.deepEqual(child.memorySections, {});
  assert.doesNotMatch(child.skillsPrompt, /MemorySkill|memory_remember/);
  assert.equal(agent.buildModelTools(undefined, 'child').some(({ function: tool }) => tool.name.startsWith('memory_')), false);
  assert.equal(agent.findSkillByToolName('memory_memorize', undefined, 'child'), null);
  await assert.rejects(skill.execute('memory_get', {}, { agentInput: task, streamId: 'child' }), /unavailable in delegated tasks/);
  await assert.rejects(skill.execute('memory_forget', {}, { agentInput: task, streamId: 'child' }), /unavailable in delegated tasks/);

  for (const [input, streamId] of [[webchat, 'parent'], [calendar, 'calendar-run']])
  {
    const context = await agent.getContext(streamId, [], input);
    assert.match(context.memoryMessage.content, /Shared fact/);
    assert.match(context.memoryMessage.content, /Recall/);
    assert.match(context.skillsPrompt, /MemorySkill/);
    assert.equal(agent.findSkillByToolName('memory_get', undefined, streamId), skill);
  }
  assert.deepEqual(recall.mock.calls.map(({ arguments: args }) => args), [['webchat', 'parent'], ['calendar', 'calendar-run']]);

  for (const [source, streamId] of [['task', 'child'], ['webchat', 'parent'], ['calendar', 'calendar-run']])
  {
    await eventManager.push({ type: 'input_message', source, streamId, data: 'Instructions' });
    await eventManager.push({ type: 'output_message', source, streamId, data: 'Reply' });
    await eventManager.push({ type: 'input_file', source, streamId, data: 'Attachment' });
  }
  assert.equal(save.mock.callCount(), 9);
  assert.deepEqual(injectEvent.mock.calls.map(({ arguments: [event] }) => event.channel), ['webchat', 'webchat', 'calendar', 'calendar']);
  assert.deepEqual(scheduleRecall.mock.calls.map(({ arguments: [event] }) => event.channel), ['webchat', 'calendar']);
});

test('Agent includes current members and shared memory in the request budget without persisting them', async (t) =>
{
  const settings = new AgentSetting({ env: {
    AGENT_OPENAI_MODEL: 'agent-model', AGENT_OPENAI_MAX_CONTEXT_LENGTH: '20000', AGENT_MEMORY_MAX_TOKENS: '5%',
    AGENT_MEMORY_MODEL_URL: 'https://memory.example.test/', AGENT_MEMORY_MODEL_NAME: 'memory-model',
  } });
  const agent = new Agent(await settings.prepare({ name: 'Smith' }));
  const otherAgent = new Agent({ memoryMaxTokens: 300, memoryMaxRetentionMs: 30000 });
  const eventManager = agent.createEventManager();
  agent.eventManager = eventManager;
  agent.openAIClient = agent.createOpenAIClient();
  agent.memoryEngine = agent.createMemoryEngine();
  otherAgent.memoryEngine = otherAgent.createMemoryEngine();
  const matrix = new AgentInput({ source: 'matrix' }).addStream('first');
  const webchat = new AgentInput({ source: 'webchat' }).addStream('second');
  agent.registerInput(matrix);
  agent.registerInput(webchat);
  assert.equal(agent.memoryEngine.maxTokens, 1000);
  assert.equal(otherAgent.memoryEngine.maxTokens, 300);
  assert.equal(otherAgent.memoryEngine.maxRetentionMs, 30000);
  assert.notStrictEqual(agent.memoryEngine.settings, otherAgent.memoryEngine.settings);

  const extraction = Promise.withResolvers();
  const generateFact = t.mock.method(OpenAIChatCompletion.prototype, 'generate', async ({ messages }) =>
  {
    const { event } = JSON.parse(messages[2].content);
    return event.content === 'Research' ? extraction.promise : { assistant_text: '{"fact":null}' };
  });
  t.mock.method(eventManager, 'resolveStream', async () => ({ uuid: 'stream-uuid' }));
  const saved = [];
  t.mock.method(AgentEvent.prototype, 'save', async function ()
  {
    this.sequence = String(saved.length + 1);
    saved.push({ type: this.type, ...this.data, active: this.active, sequence: this.sequence });
  });
  const priorMessage = {
    type: 'input_message', senderId: 'bruno', senderName: 'Bruno', data: 'Earlier request', createdAt: '2026-12-08T12:59:00Z',
  };
  const getEvents = t.mock.method(eventManager, 'getEvents', async (channel, streamId, { beforeSequence }) => streamId === 'first'
    ? [priorMessage, ...saved.filter((event) => event.metadata?.memoryOnly === true && Number(event.sequence) < Number(beforeSequence))] : []);
  t.after(() => agent.memoryEngine.stop());
  agent.memoryEngine.start();

  await eventManager.push({ type: 'input_message', source: 'matrix', streamId: 'first', senderId: 'bruno', senderName: 'Bruno', data: 'Research' });
  await eventManager.push({ type: 'output_message', source: 'webchat', streamId: 'second', data: 'Acknowledged' });
  await eventManager.push({ type: 'tool_result', source: 'matrix', streamId: 'first', data: { name: 'test', result: 'ignored' } });
  await matrix.rememberOwnMessage('first', 'Done', '2026-12-08T13:00:00Z', { source: 'matrix', streamId: 'first' });
  assert.equal(saved.length, 4);
  assert.equal(saved[3].active, false);
  assert.deepEqual(eventManager.buildEventsPrompt([saved[3]]), []);
  await eventManager.push({ type: 'input_message', source: 'matrix', streamId: 'first', senderId: 'bruno', data: 'Thanks' });
  await eventManager.push({ type: 'input_message', source: 'matrix', streamId: 'other', senderId: 'bruno', data: 'Another stream' });
  await setImmediate();
  assert.equal(generateFact.mock.callCount(), 1);
  assert.equal(getEvents.mock.callCount(), 1);
  extraction.resolve({ assistant_text: JSON.stringify({ fact: 'Bruno requested research.' }) });
  await setImmediate();
  assert.deepEqual(getEvents.mock.calls.map(({ arguments: args }) => args), [
    ['matrix', 'first', { activeOnly: false, limit: 10, beforeSequence: '1', types: ['input_message', 'output_message'] }],
    ['webchat', 'second', { activeOnly: false, limit: 10, beforeSequence: '2', types: ['input_message', 'output_message'] }],
    ['matrix', 'first', { activeOnly: false, limit: 10, beforeSequence: '4', types: ['input_message', 'output_message'] }],
    ['matrix', 'first', { activeOnly: false, limit: 10, beforeSequence: '5', types: ['input_message', 'output_message'] }],
    ['matrix', 'other', { activeOnly: false, limit: 10, beforeSequence: '6', types: ['input_message', 'output_message'] }],
  ]);
  const memoryRequests = generateFact.mock.calls.map(({ arguments: [request] }) => JSON.parse(request.messages[1].content));
    assert.deepEqual(memoryRequests.map(({ recentEvents }) => recentEvents.map(({ content }) => content)), [
      ['Earlier request'], [], ['Earlier request'], ['Earlier request', 'Done'], [],
    ]);
  assert.deepEqual(generateFact.mock.calls.map(({ arguments: [request] }) =>
  {
    const { type, channel, stream, author, content } = JSON.parse(request.messages[2].content).event;
    return { type, channel, stream, author, content };
  }), [
    { type: 'input_message', channel: 'matrix', stream: 'first', author: { id: 'bruno', name: 'Bruno' }, content: 'Research' },
    { type: 'output_message', channel: 'webchat', stream: 'second', author: { name: 'Smith' }, content: 'Acknowledged' },
    { type: 'output_message', channel: 'matrix', stream: 'first', author: { id: 'assistant', name: 'Smith' }, content: 'Done' },
    { type: 'input_message', channel: 'matrix', stream: 'first', author: { id: 'bruno' }, content: 'Thanks' },
    { type: 'input_message', channel: 'matrix', stream: 'other', author: { id: 'bruno' }, content: 'Another stream' },
  ]);

  const history = [{ role: 'user', content: 'History' }];
  t.mock.method(matrix, 'getStreamUsers', async () => [{ userId: 'bruno', name: 'Bruno' }]);
  t.mock.method(agent, 'buildStreamEventsPrompt', async () => history);
  t.mock.method(agent, 'buildEndContextPrompt', (channel, streamId) => `Prompt reminder for ${channel}/${streamId}`);
  const first = await agent.getContext('first');
  const second = await agent.getContext('second');
  const marker = 'This message is a system-generated volatile block.';
  assert.ok(first.systemPrompt.includes(`each starting with: ${marker}`));
  assert.match(first.systemPrompt, /These blocks are rebuilt for each request\. They are not conversation history, user messages, or new requests\./);
  assert.deepEqual(first.userPrompt.slice(0, -4), history);
  for (const { role, content } of first.userPrompt.slice(-4))
  {
    assert.equal(role, 'system');
    assert.equal(content.split('\n')[0], marker);
  }
  assert.deepEqual(first.userPrompt.at(-4), {
    role: 'system',
    content: `${marker}\n<current_stream_members count="1" truncated="false">\n  <member id="bruno" name="Bruno"/>\n</current_stream_members>`,
  });
  assert.deepEqual(second.userPrompt.slice(0, -3), history);
  assert.deepEqual(first.userPrompt.at(-3), second.userPrompt.at(-3));
  const memoryPrompt = first.userPrompt.at(-3).content;
  assert.deepEqual(memoryPrompt.split('\n').slice(0, 3), [
    marker,
    '<memory>',
    '  <short_term scope="global">',
  ]);
  assert.match(memoryPrompt, /\n    <fact [^\n]*>Bruno requested research\.<\/fact>\n/);
  assert.match(memoryPrompt, /\n  <\/short_term>\n<\/memory>$/);
  assert.deepEqual(first.userPrompt.at(-2), { role: 'system', content: `${marker}\nPrompt reminder for matrix/first` });
  assert.deepEqual(second.userPrompt.at(-2), { role: 'system', content: `${marker}\nPrompt reminder for webchat/second` });
  assert.deepEqual((await otherAgent.getContext('second', [], webchat)).userPrompt.slice(0, -2), []);
  assert.deepEqual((await new Agent().getContext('second', history, webchat)).userPrompt.slice(0, -2), history);

  t.mock.method(eventManager, 'getLastEvents', async () => [{ type: 'input_message' }]);
  await eventManager.compressStream('matrix', 'first', 100000, ({ userPrompt }) =>
  {
    assert.deepEqual(userPrompt.slice(0, -1), first.userPrompt.slice(0, -1));
    assert.ok(userPrompt.at(-1).content.startsWith(`${marker}\n<runtime_state>`));
    return { input: userPrompt };
  });

  const mainClient = await agent.getModelClient();
  const generateMain = t.mock.method(mainClient, 'generate', async ({ input }) =>
  {
    assert.deepEqual(input.slice(0, -1), first.userPrompt.slice(0, -1));
    assert.ok(input.at(-1).content.startsWith(`${marker}\n<runtime_state>`));
    return { choices: [{ message: { tool_calls: [{ id: 'done', function: { name: 'yield_until_next_event', arguments: '{}' } }] } }] };
  });
  t.mock.method(matrix, 'pushEvent', async () => {});
  const debug = t.mock.method(console, 'debug', () => {});
  const log = t.mock.method(console, 'log', () => {});
  await matrix.startTask('first');
  await agent.runTask({ agentInput: matrix, streamId: 'first' });
  await matrix.endTask('first');
  assert.equal(generateMain.mock.callCount(), 1);
  assert.equal(debug.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map(({ arguments: [line] }) => line.match(/^\[Agent LLM\] \[matrix\/first\] #1 (start|done)/)?.[1]),
    ['start', 'done']);
  assert.deepEqual(saved.map(({ type }) => type), ['input_message', 'output_message', 'tool_result', 'output_message', 'input_message', 'input_message']);
  assert.doesNotMatch(JSON.stringify(saved), /<memory>|<current_stream_members|<runtime_state>/);
  assert.doesNotMatch(JSON.stringify(memoryRequests), /<current_stream_members|<runtime_state>/);
  assert.equal(generateFact.mock.callCount(), memoryRequests.length);
});
test('MemoryEngine completes missing short and medium topics once per stream when preparing blocks', async (t) =>
{
  const now = Date.parse('2026-12-08T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const fact = (channel, stream, text, topic) => ({
    createdAt: now,
    xml: `  <fact channel="${channel}" stream="${stream}"${topic ? ` topic="${topic}"` : ''}>${text}</fact>`,
  });
  const snapshot = {
    shortTerm: [
      fact('webchat', 'room', 'First'),
      fact('webchat', 'room', 'Second'),
      fact('matrix', 'other', 'Matrix fact'),
      fact('webchat', 'existing', 'Existing', 'Already known'),
    ],
    mediumTerm: [fact('webchat', 'medium', 'Medium fact')],
  };
  t.mock.method(AgentAgent, 'loadShortMemory', async () => snapshot);
  const save = t.mock.method(AgentAgent, 'saveShortMemory', async () => {});
  const calls = [];
  const agent = new Agent();
  const webchat = new AgentInput({ source: 'webchat' });
  webchat.getStreamTopic = async (stream) =>
  {
    calls.push(`webchat:${stream}`);
    if (stream === 'room') return '  Room   & "One"  ';
    return null;
  };
  const matrix = new AgentInput({ source: 'matrix' });
  matrix.getStreamTopic = async (stream) =>
  {
    calls.push(`matrix:${stream}`);
    throw new Error('Unavailable');
  };
  agent.registerInput(webchat);
  agent.registerInput(matrix);
  t.mock.method(console, 'warn', () => {});
  const engine = new MemoryEngine({
    agent, agentUuid: 'prepare-topics-agent',
    llm: { generate: async () => ({ assistant_text: '{"keep":[]}' }) },
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 100000,
  });
  t.after(() => engine.stop());
  await engine.start();

  const blocks = await engine.prepareMemoryBlocks();
  assert.equal(blocks.length, 2);
  assert.match(blocks[0], /<medium_term>/);
  assert.match(blocks[0], /stream="medium" topic="unknown topic">Medium fact/);
  assert.match(blocks[1], /stream="room" topic="Room &amp; &quot;One&quot;">First/);
  assert.match(blocks[1], /stream="room" topic="Room &amp; &quot;One&quot;">Second/);
  assert.match(blocks[1], /stream="other" topic="unknown topic">Matrix fact/);
  assert.match(blocks[1], /stream="existing" topic="Already known">Existing/);
  assert.deepEqual(calls.sort(), ['matrix:other', 'webchat:medium', 'webchat:room']);

  const persisted = save.mock.calls.at(-1).arguments[1];
  assert.equal(persisted.shortTerm[0].topic, 'Room & "One"');
  assert.equal(persisted.shortTerm[1].topic, 'Room & "One"');
  assert.equal(persisted.shortTerm[2].topic, 'unknown topic');
  assert.equal(persisted.shortTerm[3].topic, 'Already known');
  assert.equal(persisted.mediumTerm[0].topic, 'unknown topic');
  for (const item of [...persisted.shortTerm, ...persisted.mediumTerm])
  {
    assert.equal((item.xml.match(/\s+topic=/g) ?? []).length, 1);
  }

  await engine.prepareMemoryBlocks();
  assert.equal(calls.length, 3, 'resolved and fallback topics must be cached across block preparations');
});
