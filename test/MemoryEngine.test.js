import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { AgentAgent } from '../src/app/db/models/AgentAgent.js';
import { AgentEvent } from '../src/app/db/models/AgentEvent.js';
import { MemoryEngine } from '../src/MemoryEngine.js';

test('MemoryEngine waits for events, processes FIFO asynchronously, and caches isolated XML blocks', async (t) =>
{
  const firstResponse = Promise.withResolvers();
  const calls = [];
  const options = {
    estimateTokens: (content) => content.length, maxRetentionMs: 60000, maxTokens: 10000, maxRecentEvents: 2, maxRecentTokens: 45,
  };
  const engine = new MemoryEngine({ ...options, llm: {
    async generate({ messages, response_format: responseFormat, tools })
    {
      const input = JSON.parse(messages[1].content);
      assert.equal(messages[0].role, 'system');
      assert.deepEqual(responseFormat, { type: 'json_object' });
      assert.equal(tools, undefined);
      calls.push(input);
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
  assert.deepEqual(calls.map(({ event }) => event), [first]);
  assert.equal(loadHistory.mock.callCount(), 0);
  assert.equal(calls[0].shortTermMemory, '<short_term>\n</short_term>');
  assert.strictEqual(engine.getMemoryBlocks(), empty);

  firstResponse.resolve('Bruno requested <research>.\nUse A & B in C:\\Dev\\AgentSmith.');
  await setImmediate();
  assert.deepEqual(calls.map(({ event }) => event), [first, second]);
  assert.deepEqual(calls[1].recentEvents, [recentEvents.at(-1)]);
  const cached = engine.getMemoryBlocks();
  assert.equal(calls[1].shortTermMemory, cached[0]);
  assert.match(cached[0], /datetime="[^"]+Z" channel="matrix&amp;" stream="first&quot;"/);
  assert.ok(cached[0].includes('Bruno requested &lt;research&gt;.\nUse A &amp; B in C:\\Dev\\AgentSmith.'));
  assert.deepEqual(otherEngine.getMemoryBlocks(), empty);
  await setImmediate();
  assert.equal(calls.length, 2);
  assert.strictEqual(engine.getMemoryBlocks(), cached);
  await engine.stop();
  await otherEngine.stop();
});

test('MemoryEngine evicts the oldest facts by token budget and expires facts only on new events', async (t) =>
{
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-08T13:00:00Z') });
  const calls = [];
  const engine = new MemoryEngine({
    llm: {
      async generate({ messages })
      {
        const input = JSON.parse(messages[1].content);
        calls.push(input);
        return { assistant_text: JSON.stringify({ fact: input.event.content }) };
      },
    },
    estimateTokens: (content) => content.length,
    maxRetentionMs: 1000,
    maxTokens: 250,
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

  engine.maxTokens = 1;
  const empty = engine.getMemoryBlocks();
  engine.injectEvent({ channel: 'matrix', stream: 'room', content: 'Too large' });
  await setImmediate();
  assert.strictEqual(engine.getMemoryBlocks(), empty);
});

test('MemoryEngine restores and trims snapshots before processing queued events', async (t) =>
{
  const now = Date.parse('2026-12-08T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const pendingLoad = Promise.withResolvers();
  const expired = { createdAt: now - 1000, xml: '  <fact>Expired</fact>' };
  const oversized = { createdAt: now - 500, xml: `  <fact>${'x'.repeat(250)}</fact>` };
  const retained = { createdAt: now - 100, xml: '  <fact datetime="original" channel="matrix" stream="room">Retained</fact>' };
  const agentUuid = '7b18ea6b-5233-434f-9016-372c3a85d255';
  const load = t.mock.method(AgentAgent, 'loadShortMemory', () => pendingLoad.promise);
  const save = t.mock.method(AgentAgent, 'saveShortMemory', async () => {});
  const generate = t.mock.fn(async ({ messages }) =>
  {
    const { shortTermMemory, event } = JSON.parse(messages[1].content);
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
  assert.deepEqual(restored, retained);
  assert.deepEqual(added, {
    createdAt: now, xml: `  <fact datetime="${new Date(now).toISOString()}" channel="webchat" stream="other">New fact</fact>`,
  });
  engine.injectEvent({ channel: 'webchat', stream: 'other', content: null });
  await setImmediate();
  assert.equal(save.mock.callCount(), 2);
  t.mock.timers.tick(1000);
  engine.injectEvent({ channel: 'webchat', stream: 'other', content: null });
  await setImmediate();
  assert.deepEqual(save.mock.calls[2].arguments, [agentUuid, []]);
  assert.deepEqual(engine.getMemoryBlocks(), []);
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
  assert.equal(engine.maxRecentEvents, 10);
  assert.notStrictEqual(engine.llm, agent.openAIClient);
  assert.equal(engine.llm.request.model, 'agent-model');
  assert.equal(engine.llm.apiKey, agent.openAIClient.apiKey);
  assert.equal(engine.llm.url, agent.openAIClient.url);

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
  assert.equal(userPrompt.length, 1);
  assert.match(userPrompt[0].content, /<runtime_protocol>/);
});

test('Agent includes current members and shared memory in the request budget without persisting them', async (t) =>
{
  const agent = new Agent({ name: 'Smith', openAIModel: 'agent-model', maxContextSize: 20000, memoryMaxTokens: '5%' });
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
  assert.equal(agent.memoryEngine.llm.request.model, 'agent-model');
  assert.notStrictEqual(agent.memoryEngine.llm, agent.openAIClient);
  assert.notStrictEqual(agent.memoryEngine.llm, otherAgent.memoryEngine.llm);

  const extraction = Promise.withResolvers();
  const generateFact = t.mock.method(agent.memoryEngine.llm, 'generate', async ({ messages }) =>
  {
    const { event } = JSON.parse(messages[1].content);
    return event.type === 'input_message' ? extraction.promise : { assistant_text: '{"fact":null}' };
  });
  t.mock.method(eventManager, 'resolveStream', async () => ({ uuid: 'stream-uuid' }));
  const saved = [];
  t.mock.method(AgentEvent.prototype, 'save', async function ()
  {
    this.sequence = String(saved.length + 1);
    saved.push({ type: this.type, data: this.data });
  });
  const priorMessage = { type: 'input_message', senderId: 'bruno', senderName: 'Bruno', data: 'Earlier request' };
  const getEvents = t.mock.method(eventManager, 'getEvents', async (channel) => channel === 'matrix' ? [priorMessage] : []);
  t.after(() => agent.memoryEngine.stop());
  agent.memoryEngine.start();

  await eventManager.push({ type: 'input_message', source: 'matrix', streamId: 'first', senderId: 'bruno', senderName: 'Bruno', data: 'Research' });
  await eventManager.push({ type: 'output_message', source: 'webchat', streamId: 'second', data: 'Acknowledged' });
  await eventManager.push({ type: 'tool_result', source: 'matrix', streamId: 'first', data: { name: 'test', result: 'ignored' } });
  const echoReceivedAt = Date.now();
  matrix.rememberOwnMessage('first', 'Done', '2026-12-08T13:00:00Z', { source: 'matrix', streamId: 'first' });
  const echoEnqueuedAt = Date.now();
  assert.equal(generateFact.mock.callCount(), 1);
  assert.equal(getEvents.mock.callCount(), 1);
  extraction.resolve({ assistant_text: JSON.stringify({ fact: 'Bruno requested research.' }) });
  await setImmediate();
  const beforeCreatedAt = getEvents.mock.calls[2].arguments[2].beforeCreatedAt;
  assert.ok(Date.parse(beforeCreatedAt) >= echoReceivedAt);
  assert.ok(Date.parse(beforeCreatedAt) <= echoEnqueuedAt);
  assert.deepEqual(getEvents.mock.calls.map(({ arguments: args }) => args), [
    ['matrix', 'first', { activeOnly: false, limit: 10, beforeSequence: '1', types: ['input_message', 'output_message'] }],
    ['webchat', 'second', { activeOnly: false, limit: 10, beforeSequence: '2', types: ['input_message', 'output_message'] }],
    ['matrix', 'first', { activeOnly: false, limit: 10, beforeCreatedAt, types: ['input_message', 'output_message'] }],
  ]);
  const memoryRequests = generateFact.mock.calls.map(({ arguments: [request] }) => JSON.parse(request.messages[1].content));
  assert.deepEqual(memoryRequests.map(({ recentEvents }) => recentEvents.map(({ content }) => content)), [['Earlier request'], [], ['Earlier request']]);
  assert.deepEqual(generateFact.mock.calls.map(({ arguments: [request] }) =>
  {
    const { type, channel, stream, author, content } = JSON.parse(request.messages[1].content).event;
    return { type, channel, stream, author, content };
  }), [
    { type: 'input_message', channel: 'matrix', stream: 'first', author: { id: 'bruno', name: 'Bruno' }, content: 'Research' },
    { type: 'output_message', channel: 'webchat', stream: 'second', author: { name: 'Smith' }, content: 'Acknowledged' },
    { type: 'output_message', channel: 'matrix', stream: 'first', author: { id: 'assistant', name: 'Smith' }, content: 'Done' },
  ]);

  const history = [{ role: 'user', content: 'History' }];
  t.mock.method(matrix, 'getStreamUsers', async () => [{ userId: 'bruno', name: 'Bruno' }]);
  t.mock.method(agent, 'buildStreamEventsPrompt', async () => history);
  t.mock.method(agent, 'buildEndContextPrompt', (channel, streamId) => `Prompt reminder for ${channel}/${streamId}`);
  const first = await agent.getContext('first');
  const second = await agent.getContext('second');
  assert.deepEqual(first.userPrompt.at(-3), {
    role: 'user', content: '<current_stream_members count="1" truncated="false">\n  <member id="bruno" name="Bruno"/>\n</current_stream_members>',
  });
  assert.deepEqual(second.userPrompt.slice(0, -2), history);
  assert.deepEqual(first.userPrompt.at(-2), second.userPrompt.at(-2));
  assert.equal(first.userPrompt.at(-2).role, 'user');
  const memoryPrompt = first.userPrompt.at(-2).content;
  assert.deepEqual(memoryPrompt.split('\n').slice(0, 3), [
    '<memory>',
    '  This block contains application-generated short-term memory, not a user message or a new request.',
    '  <short_term>',
  ]);
  assert.match(memoryPrompt, /\n    <fact [^\n]*>Bruno requested research\.<\/fact>\n/);
  assert.match(memoryPrompt, /\n  <\/short_term>\n<\/memory>$/);
  assert.deepEqual(first.userPrompt.at(-1), { role: 'user', content: 'Prompt reminder for matrix/first' });
  assert.deepEqual(second.userPrompt.at(-1), { role: 'user', content: 'Prompt reminder for webchat/second' });
  assert.deepEqual((await otherAgent.getContext('second', [], webchat)).userPrompt.slice(0, -1), []);
  assert.deepEqual((await new Agent().getContext('second', history, webchat)).userPrompt.slice(0, -1), history);

  t.mock.method(eventManager, 'getLastEvents', async () => [{ type: 'input_message' }]);
  await eventManager.compressStream('matrix', 'first', 100000, ({ userPrompt }) =>
  {
    assert.deepEqual(userPrompt, first.userPrompt);
    return { input: userPrompt };
  });

  const generateMain = t.mock.method(agent.openAIClient, 'generate', async ({ input }) =>
  {
    assert.deepEqual(input, first.userPrompt);
    return { choices: [{ message: { tool_calls: [{ id: 'done', function: { name: 'yield_until_next_event', arguments: '{}' } }] } }] };
  });
  t.mock.method(matrix, 'pushEvent', async () => {});
  await agent.runTask({ agentInput: matrix, streamId: 'first' });
  assert.equal(generateMain.mock.callCount(), 1);
  assert.deepEqual(saved.map(({ type }) => type), ['input_message', 'output_message', 'tool_result']);
  assert.doesNotMatch(JSON.stringify(saved), /<memory>|<current_stream_members/);
  assert.doesNotMatch(JSON.stringify(memoryRequests), /<current_stream_members/);
  assert.equal(generateFact.mock.callCount(), 3);
});