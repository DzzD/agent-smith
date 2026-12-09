import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';

test('Agent extracts prompt cache and reasoning metrics from chat completion usage', () =>
{
  assert.deepEqual(Agent.getModelCallMetrics({
    usage: {
      prompt_tokens: 1000,
      prompt_tokens_details: { cached_tokens: 750 },
      completion_tokens: 250,
      completion_tokens_details: { reasoning_tokens: 128 },
    },
  }), {
    promptTokens: 1000,
    cachedPromptTokens: 750,
    outputTokens: 250,
    cachePercent: '75.0',
    hasReasoning: true,
    reasoningTokens: 128,
  });
});

test('Agent supports response usage aliases and reasoning content', () =>
{
  assert.deepEqual(Agent.getModelCallMetrics({
    usage: {
      input_tokens: 400,
      input_tokens_details: { cached_tokens: 100 },
      output_tokens: 80,
      output_tokens_details: { reasoning_tokens: 0 },
    },
    choices: [{ message: { reasoning_content: 'Internal reasoning' } }],
  }), {
    promptTokens: 400,
    cachedPromptTokens: 100,
    outputTokens: 80,
    cachePercent: '25.0',
    hasReasoning: true,
    reasoningTokens: 0,
  });

  assert.deepEqual(Agent.getModelCallMetrics({}), {
    promptTokens: null,
    cachedPromptTokens: null,
    outputTokens: null,
    cachePercent: null,
    hasReasoning: false,
    reasoningTokens: null,
  });

  assert.deepEqual(Agent.getModelCallMetrics({
    usage: {
      prompt_tokens: 0,
      prompt_tokens_details: { cached_tokens: 0 },
      completion_tokens: 0,
      completion_tokens_details: { reasoning_tokens: 0 },
    },
  }), {
    promptTokens: 0,
    cachedPromptTokens: 0,
    outputTokens: 0,
    cachePercent: '0.0',
    hasReasoning: false,
    reasoningTokens: 0,
  });
});

test('Agent propagates the chat completion streaming option', () =>
{
  const agent = new Agent({ openAIStream: true });

  assert.equal(agent.createOpenAIClient().stream, true);
});

test('exposes runtime state from the previous successful model call in the same stream', async (t) =>
{
  const agent = new Agent({ openAIModel: 'configured-model', maxContextSize: 20_000 });
  const agentInput = { source: 'webchat', startSubTask: async () => {}, endSubTask: async () => {}, pushEvent: async () => {} };
  const otherInput = { ...agentInput, source: 'matrix' };
  const skillsPrompt = '<skills>Test capability</skills>';
  t.mock.method(agent, 'buildSkillsPrompt', () => skillsPrompt);
  t.mock.method(agent, 'buildInputStreamPrompt', () => '');
  t.mock.method(agent, 'buildStreamEventsPrompt', async () => [{ role: 'user', content: 'What model are you using?' }]);
  t.mock.method(agent.triggerManager, 'listActiveForStream', async () => []);
  agent.openAIClient = agent.createOpenAIClient();
  agent.memoryEngine = { getMemoryBlocks: () => ['<short_term><fact>Test fact</fact></short_term>'] };
  const generate = t.mock.method(agent.openAIClient, 'generate', async (options) => ({
    ...(generate.mock.callCount() === 0 ? { model: 'served<&>', usage: { prompt_tokens: 2_000 } } : {}),
    request: agent.openAIClient.buildRequest(options),
    choices: [{ message: { tool_calls: [{ id: 'done', function: { name: 'yield_until_next_event', arguments: '{}' } }] } }],
  }));
  const args = { agentInput, streamId: 'room' };
  await agent.runTask(args);
  const streamKey = agent.getStreamKey(agentInput, 'room');
  assert.equal(agent.lastModelCallStats.get(streamKey).lastSuccessfulCall.promptTokens, 2_000);
  const [firstRequest] = generate.mock.calls[0].arguments;
  assert.match(firstRequest.input.at(-1).content, /<requested_model>configured-model<\/requested_model>/);
  assert.match(firstRequest.input.at(-1).content, /<context_limit tokens="20000" source="configured" compaction_threshold_tokens="19000"/);
  assert.match(firstRequest.input.at(-1).content, /compaction_target_tokens="15000"/);
  assert.doesNotMatch(firstRequest.input.at(-1).content, /<last_successful_call/);
  assert.doesNotMatch(firstRequest.input.at(-2).content, /<\/current_datetime>/);
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(otherInput, 'room'), /<last_successful_call/);
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(agentInput, 'other'), /<last_successful_call/);

  agent.memoryEngine = null;
  await agent.runTask(args);
  const [secondRequest] = generate.mock.calls[1].arguments;
  const state = secondRequest.input.at(-1).content;
  assert.match(state, /<reported_model>served&lt;&amp;&gt;<\/reported_model>/);
  assert.match(state, /<last_successful_call duration_ms="\d+">/);
  assert.match(state, /<input_context tokens="2000" percent_of_limit="10\.0" source="api_usage"/);
  for (const name of ['system', 'skills', 'tools', 'messages'])
  {
    assert.match(state, new RegExp(`<${name} tokens="[1-9]\\d*" percent_of_limit="\\d+\\.\\d"`));
  }
  const sentMessages = agent.openAIClient.buildRequest(firstRequest).messages.filter(({ role }) => role !== 'system');
  const messagesWithoutMemory = sentMessages.filter(({ content }) => !content.startsWith(`${Agent.VOLATILE_USER_MESSAGE_MARKER}\n<memory>`));
  assert.equal(messagesWithoutMemory.length, sentMessages.length - 1);
  const messagesChars = JSON.stringify(messagesWithoutMemory).length;
  const expectedMemoryTokens = Math.ceil((JSON.stringify(sentMessages).length - messagesChars) / agent.openAIClient.averageCharsPerToken);
  const expectedMessagesTokens = Math.ceil(messagesChars / agent.openAIClient.averageCharsPerToken);
  assert.ok(state.includes(`<short_memory tokens="${expectedMemoryTokens}" percent_of_limit="${(expectedMemoryTokens / 200).toFixed(1)}" />`));
  assert.ok(state.includes(`<messages tokens="${expectedMessagesTokens}" `));
  assert.match(agent.buildRuntimeStatePrompt(agentInput, 'room'), /<input_context tokens="\d+" percent_of_limit="[\d.]+" source="estimated"/);
  assert.match(agent.buildRuntimeStatePrompt(agentInput, 'room'), /<short_memory tokens="0" percent_of_limit="0\.0"/);
  await agent.stop();
  assert.equal(agent.lastModelCallStats.size, 0);
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(agentInput, 'room'), /<last_successful_call/);
});

test('compresses the complete request, including its closing instruction, before sending it', async (t) =>
{
  const agent = new Agent({ maxContextSize: 100, inlineToolMaxSize: 1_000 });
  const agentInput = { source: 'test', startSubTask: async () => {}, endSubTask: async () => {}, pushEvent: async () => {} };
  const context = content => ({
    systemPrompt: 'system',
    userPrompt: [{ role: 'user', content }, { role: 'user', content: 'closing instruction' }],
    loadedSkillNames: new Set(),
  });
  const original = context('a'.repeat(90));
  const compressed = context('b'.repeat(60));
  let current = original;
  t.mock.method(agent, 'getContext', async () => current);
  let measured;
  const generate = t.mock.fn(async (options) =>
  {
    assert.equal(options, measured);
    assert.deepEqual(options.input, compressed.userPrompt);
    return { choices: [{ message: { tool_calls: [{ id: 'done', function: { name: 'yield_until_next_event', arguments: '{}' } }] } }] };
  });
  agent.openAIClient = {
    averageCharsPerToken: 1,
    getContextTokenSize(options)
    {
      measured = options;
      return options.input.reduce((size, { content }) => size + content.length, 0);
    },
    generate,
  };
  const compress = t.mock.fn(async (source, streamId, target, buildOptions) =>
  {
    assert.deepEqual([source, streamId, target], ['test', 'room', 75]);
    assert.deepEqual(buildOptions(original), measured);
    current = compressed;
  });
  agent.eventManager = { compressStream: compress };
  await agent.runTask({ agentInput, streamId: 'room' });
  assert.equal(compress.mock.callCount(), 1);
  assert.equal(generate.mock.callCount(), 1);
});

test('does not treat a refreshed closing instruction as conversation progress', async (t) =>
{
  const agent = new Agent();
  const agentInput = { source: 'test', startSubTask: async () => {}, endSubTask: async () => {} };
  let iteration = 0;
  t.mock.method(agent, 'getContext', async () => ({
    systemPrompt: 'system',
    userPrompt: [{ role: 'user', content: 'request' }, { role: 'user', content: `closing instruction ${++iteration}` }],
    loadedSkillNames: new Set(),
  }));
  t.mock.method(agent, 'onNoToolCallError', async () => {});
  agent.openAIClient = agent.createOpenAIClient();
  const generate = t.mock.method(agent.openAIClient, 'generate', async () =>
  {
    assert.equal(iteration, 1);
    return { choices: [] };
  });

  await assert.rejects(agent.runTask({ agentInput, streamId: 'room' }), /Context did not change between iterations/);
  assert.equal(generate.mock.callCount(), 1);
});

test('blocks an oversized request after compression and reserves the configured output capacity', async (t) =>
{
  const agent = new Agent({ maxContextSize: 100 });
  const answer = t.mock.fn(async () => {});
  const agentInput = { source: 'test', answer };
  const getModelCallOptions = t.mock.method(agent, 'getModelCallOptions', () => ({ request: { max_completion_tokens: 30 } }));
  t.mock.method(agent, 'getContext', async () => ({ systemPrompt: 'system', userPrompt: [], loadedSkillNames: new Set() }));
  const getContextTokenSize = t.mock.fn(() => 71);
  const generate = t.mock.fn();
  agent.openAIClient = { averageCharsPerToken: 1, getContextTokenSize, generate };
  const compress = t.mock.fn(async (source, streamId, target) =>
  {
    assert.equal(target, 70);
    const stats = agent.lastModelCallStats.get(agent.getStreamKey(agentInput, streamId));
    assert.deepEqual(stats.contextBudget, { reservedTokens: 30, inputBudget: 70, targetSize: 70 });
    const state = agent.buildRuntimeStatePrompt(agentInput, streamId);
    assert.match(state, /compaction_threshold_tokens="70" compaction_target_tokens="70"/);
    assert.doesNotMatch(state, /<last_successful_call/);
    assert.equal(getModelCallOptions.mock.callCount(), 1);
  });
  agent.eventManager = { compressStream: compress };
  await assert.rejects(agent.runTask({ agentInput, streamId: 'room' }), /71 input tokens plus 30 reserved, limit 100/);
  assert.equal(agent.lastModelCallStats.size, 0);
  const state = agent.buildRuntimeStatePrompt(agentInput, 'room');
  assert.match(state, /compaction_threshold_tokens="70" compaction_target_tokens="70"/);
  assert.equal(getModelCallOptions.mock.callCount(), 2);
  assert.equal(compress.mock.callCount(), 1);
  assert.equal(getContextTokenSize.mock.callCount(), 2);
  assert.equal(generate.mock.callCount(), 0);
  assert.match(answer.mock.calls[0].arguments[1], /too large after compression/);
});