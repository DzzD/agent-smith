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
  t.mock.method(agent, 'getModelCallOptions', () => ({ request: { max_completion_tokens: 30 } }));
  t.mock.method(agent, 'getContext', async () => ({ systemPrompt: 'system', userPrompt: [], loadedSkillNames: new Set() }));
  const getContextTokenSize = t.mock.fn(() => 71);
  const generate = t.mock.fn();
  agent.openAIClient = { averageCharsPerToken: 1, getContextTokenSize, generate };
  const compress = t.mock.fn(async (source, streamId, target) => assert.equal(target, 70));
  agent.eventManager = { compressStream: compress };
  await assert.rejects(agent.runTask({ agentInput, streamId: 'room' }), /71 input tokens plus 30 reserved, limit 100/);
  assert.equal(compress.mock.callCount(), 1);
  assert.equal(getContextTokenSize.mock.callCount(), 2);
  assert.equal(generate.mock.callCount(), 0);
  assert.match(answer.mock.calls[0].arguments[1], /too large after compression/);
});