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
  agent.volatileMessageRole = 'system';
  agent.runtimeStateMessageRole = 'user';
  const agentInput = {
    source: 'webchat', startSubTask: async () => {}, endSubTask: async () => {}, pushEvent: async () => {}, getStreamUsers: async () => [],
  };
  const otherInput = { ...agentInput, source: 'matrix' };
  const skillsPrompt = '<skills>Test capability</skills>';
  t.mock.method(agent, 'buildSkillsPrompt', () => skillsPrompt);
  t.mock.method(agent, 'buildInputStreamPrompt', () => '');
  t.mock.method(agent, 'buildStreamEventsPrompt', async () => [
    { role: 'user', content: 'What model are you using?' },
    { role: 'system', content: '<protocol_error>Use a tool.</protocol_error>' },
  ]);
  t.mock.method(agent.triggerManager, 'listActiveForStream', async () => []);
  const log = t.mock.method(console, 'log', () => {});
  agent.openAIClient = agent.createOpenAIClient();
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(agentInput, 'room'), /<memory_embedding_model>/);
  agent.memoryEngine = {
    embeddingClient: { model: 'embeddings<&>' },
    getMemoryBlocks: () => ['<medium_term>\n<fact>Retained fact</fact>\n</medium_term>', '<short_term>\n<fact>Recent fact</fact>\n</short_term>'],
    getRecallBlock: (channel, streamId) => channel === 'webchat' && streamId === 'room'
      ? '<long_term_memory_index>\n  <memory uuid="atlas">Atlas\n  Notes</memory>\n</long_term_memory_index>' : undefined,
  };
  const generate = t.mock.method(agent.openAIClient, 'generate', async (options) => ({
    ...(generate.mock.callCount() === 0 ? {
      model: 'served<&>',
      cost: '0.0123',
      usage: { prompt_tokens: 2_000, prompt_tokens_details: { cached_tokens: 1_500 }, completion_tokens: 80,
        completion_tokens_details: { reasoning_tokens: 32 } },
      metrics: { durationMs: 500, timeToFirstTokenMs: 100, outputTokensPerSecond: 200 },
    } : generate.mock.callCount() === 2 ? {
      cost: 0,
      usage: { prompt_tokens: 200, prompt_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    } : {}),
    request: agent.openAIClient.buildRequest(options),
    choices: [{ message: { tool_calls: [{ id: 'done', function: { name: 'yield_until_next_event', arguments: '{}' } }] } }],
  }));
  const args = { agentInput, streamId: 'room' };
  await agent.runTask(args);
  const streamKey = agent.getStreamKey(agentInput, 'room');
  assert.equal(agent.lastModelCallStats.get(streamKey).lastSuccessfulCall.promptTokens, 2_000);
  const [startLog, doneLog] = log.mock.calls.map(({ arguments: [line] }) => line);
  assert.match(startLog, /\[webchat\/room\] #1 start \| context=\d+ms \| sincePreviousCall=n\/a \| estimatedInput=\d+ tokens/);
  assert.match(doneLog, /duration=\d+ms \| http=500ms \| TTFT=100ms \| outputSpeed=200\.00 tokens\/s/);
  assert.match(doneLog, /promptTokens=2000 \| cachedTokens=1500 \| promptCache=75\.0% \| outputTokens=80/);
  const [firstRequest] = generate.mock.calls[0].arguments;
  assert.match(firstRequest.instructions, /The <runtime_state> block uses the user role\. Other volatile blocks use the system role\./);
  assert.deepEqual(firstRequest.input.map(({ role }) => role), ['user', 'system', 'system', 'system', 'system', 'user']);
  assert.ok(firstRequest.input.at(-1).content.includes(`<requested_model>${agent.openAIModel}</requested_model>`));
  assert.ok(firstRequest.input.at(-1).content.includes('<memory_embedding_model>embeddings&lt;&amp;&gt;</memory_embedding_model>'));
  assert.match(firstRequest.input.at(-1).content, /<context_limit tokens="20000" source="configured" compaction_threshold_tokens="19000"/);
  assert.match(firstRequest.input.at(-1).content, /compaction_target_tokens="15000"/);
  assert.doesNotMatch(firstRequest.input.at(-1).content, /<last_successful_call/);
  assert.doesNotMatch(firstRequest.input.at(-2).content, /<\/current_datetime>/);
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(otherInput, 'room'), /<last_successful_call/);
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(agentInput, 'other'), /<last_successful_call/);

  const [memoryMessage] = firstRequest.input.filter(({ content }) => content.startsWith(`${Agent.VOLATILE_USER_MESSAGE_MARKER}\n<memory>`));
  const expectedLevels = {
    long_term_index: '  <long_term_index scope="current_stream">\n    <memory uuid="atlas">Atlas\n    Notes</memory>\n  </long_term_index>',
    medium_term: '  <medium_term scope="global">\n    <fact>Retained fact</fact>\n  </medium_term>',
    short_term: '  <short_term scope="global">\n    <fact>Recent fact</fact>\n  </short_term>',
  };
  const expectedMemoryMessage = (levels) => [Agent.VOLATILE_USER_MESSAGE_MARKER, '<memory>', ...levels, '</memory>'].join('\n');
  assert.equal(memoryMessage.content, expectedMemoryMessage(Object.values(expectedLevels)));
  for (const [input, streamId] of [[otherInput, 'room'], [agentInput, 'other']])
  {
    const otherContext = await agent.getContext(streamId, [], input);
    assert.equal(otherContext.memoryMessage.content, expectedMemoryMessage([expectedLevels.medium_term, expectedLevels.short_term]));
  }

  agent.memoryEngine = null;
  await agent.runTask(args);
  assert.match(log.mock.calls[3].arguments[0], /http=n\/a \| TTFT=n\/a .*promptCache=n\/a/);
  const [secondRequest] = generate.mock.calls[1].arguments;
  const state = secondRequest.input.at(-1).content;
  assert.match(state, /<reported_model>served&lt;&amp;&gt;<\/reported_model>/);
  assert.match(state, /<last_successful_call duration_ms="\d+">/);
  assert.match(state, /<input_context tokens="2000" percent_of_limit="10\.0" source="api_usage"/);
  assert.ok(state.includes('<reasoning tokens="32" source="api_usage" />'));
  assert.ok(state.includes('<cost>0.0123</cost>'));
  assert.ok(state.includes('<prompt_cache cached_tokens="1500" hit_percent="75.0" />'));
  for (const name of ['system', 'skills', 'tools', 'messages'])
  {
    assert.match(state, new RegExp(`<${name} tokens="[1-9]\\d*" percent_of_limit="\\d+\\.\\d"`));
  }
  const { model, messages: [instructions, ...sentMessages] } = agent.openAIClient.buildRequest(firstRequest);
  assert.equal(model, agent.openAIModel);
  assert.deepEqual(instructions, { role: 'system', content: firstRequest.instructions });
  assert.deepEqual(sentMessages, firstRequest.input);
  const messagesWithoutMemory = sentMessages.filter(({ content }) => !content.startsWith(`${Agent.VOLATILE_USER_MESSAGE_MARKER}\n<memory>`));
  assert.equal(messagesWithoutMemory.length, sentMessages.length - 1);
  const messagesWithoutProtocol = messagesWithoutMemory.filter(({ content }) =>
    !content.startsWith(`${Agent.VOLATILE_USER_MESSAGE_MARKER}\n<runtime_protocol>`));
  assert.equal(messagesWithoutProtocol.length, messagesWithoutMemory.length - 1);
  const messagesChars = JSON.stringify(messagesWithoutProtocol).length;
  const withoutMemoryChars = JSON.stringify(messagesWithoutMemory).length;
  const expectedMemoryTokens = Math.ceil((JSON.stringify(sentMessages).length - withoutMemoryChars) / agent.openAIClient.averageCharsPerToken);
  const expectedProtocolTokens = Math.ceil((withoutMemoryChars - messagesChars) / agent.openAIClient.averageCharsPerToken);
  const expectedMessagesTokens = Math.ceil(messagesChars / agent.openAIClient.averageCharsPerToken);
  const memoryStats = state.match(/<memory tokens="[^\n]+>[\s\S]*?<\/memory>/)[0];
  assert.deepEqual(
    [...memoryStats.matchAll(/<(\w+) tokens="[^"]+"[^>]+\/>/g)].map(([, name]) => name),
    ['long_term_index', 'medium_term', 'short_term'],
  );
  assert.ok(memoryStats.includes(`<memory tokens="${expectedMemoryTokens}" percent_of_limit="${(expectedMemoryTokens / 200).toFixed(1)}">`));
  for (const [name, content] of Object.entries(expectedLevels))
  {
    const tokens = Math.ceil((JSON.stringify(content).length - 2) / agent.openAIClient.averageCharsPerToken);
    assert.ok(memoryStats.includes(`<${name} tokens="${tokens}" percent_of_limit="${(tokens / 200).toFixed(1)}" />`));
  }
  assert.ok(state.includes(`<messages tokens="${expectedMessagesTokens}" `));
  assert.ok(state.includes(`${memoryStats}\n      <runtime_protocol tokens="${expectedProtocolTokens}" `));
  assert.ok(!secondRequest.input.some(({ content }) => content.startsWith(`${Agent.VOLATILE_USER_MESSAGE_MARKER}\n<memory>`)));
  const latestState = agent.buildRuntimeStatePrompt(agentInput, 'room');
  assert.match(latestState, /<input_context tokens="\d+" percent_of_limit="[\d.]+" source="estimated"/);
  assert.doesNotMatch(latestState, /<cost>|<prompt_cache|<reasoning\b/);
  for (const name of ['memory', ...Object.keys(expectedLevels)])
  {
    assert.ok(latestState.includes(`<${name} tokens="0" percent_of_limit="0.0"`));
  }
  agent.memoryEngine = {
    getMemoryBlocks: () => [],
    getRecallBlock: () => '<long_term_memory_index>Newly recalled fact</long_term_memory_index>',
  };
  await agent.runTask(args);
  const [thirdRequest] = generate.mock.calls[2].arguments;
  assert.ok(thirdRequest.input.some(({ content }) => content.includes('<long_term_index scope="current_stream">Newly recalled fact')));
  const stateWithNewRecall = thirdRequest.input.at(-1).content;
  assert.match(stateWithNewRecall, /<current_long_term_index tokens="[1-9]\d*" percent_of_limit="[\d.]+" source="estimated"/);
  assert.match(stateWithNewRecall, /<long_term_index tokens="0" percent_of_limit="0\.0"/);
  const zeroState = agent.buildRuntimeStatePrompt(agentInput, 'room');
  assert.ok(zeroState.includes('<reasoning tokens="0" source="api_usage" />'));
  assert.ok(zeroState.includes('<cost>0</cost>'));
  assert.ok(zeroState.includes('<prompt_cache cached_tokens="0" hit_percent="0.0" />'));
  assert.match(zeroState, /<long_term_index tokens="[1-9]\d*"/);
  agent.memoryEngine = null;
  await agent.stop();
  assert.equal(agent.lastModelCallStats.size, 0);
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(agentInput, 'room'), /<last_successful_call/);
});

test('separates time between model calls from time spent in the model', async (t) =>
{
  const agent = new Agent();
  const agentInput = { source: 'test', startSubTask: async () => {}, endSubTask: async () => {} };
  let now = 0;
  let iteration = 0;
  const log = t.mock.method(console, 'log', () => {});
  t.mock.method(performance, 'now', () => now);
  t.mock.method(agent, 'getContext', async () =>
  {
    now += 300;
    const userPrompt = [{ role: 'user', content: `iteration ${++iteration}` }];
    return { systemPrompt: 'system', userPrompt, streamEventsPrompt: userPrompt, loadedSkillNames: new Set() };
  });
  agent.openAIClient = agent.createOpenAIClient();
  t.mock.method(agent.openAIClient, 'generate', async () =>
  {
    now += 1_000;
    return { choices: [{ message: { tool_calls: [{ id: 'call', function: { name: 'yield_until_next_event', arguments: '{}' } }] } }] };
  });
  t.mock.method(agent, 'executeToolCalls', async () =>
  {
    now += 60_000;
    return iteration === 1 ? [] : [{ result: { controlAction: 'yield' } }];
  });

  await agent.runTask({ agentInput, streamId: 'room' });
  const lines = log.mock.calls.map(({ arguments: [line] }) => line);
  assert.match(lines[2], /#2 start \| context=300ms \| sincePreviousCall=60300ms/);
  assert.match(lines[3], /#2 done .*duration=1000ms/);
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

test('ends the turn after a blank response with no tool calls', async (t) =>
{
  const agent = new Agent();
  const pushEvent = t.mock.fn(async () => {});
  const agentInput = { source: 'test', startSubTask: async () => {}, endSubTask: async () => {}, pushEvent };
  const warn = t.mock.method(console, 'warn', () => {});
  t.mock.method(agent, 'getContext', async () => ({
    systemPrompt: 'system',
    userPrompt: [{ role: 'user', content: 'request' }],
    loadedSkillNames: new Set(),
  }));
  agent.openAIClient = agent.createOpenAIClient();
  const generate = t.mock.method(agent.openAIClient, 'generate', async () => ({ assistant_text: ' \n ', choices: [] }));

  await agent.runTask({ agentInput, streamId: 'room' });

  assert.equal(generate.mock.callCount(), 1);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(pushEvent.mock.calls[0].arguments[0].data.reason, 'assistant_no_tool_call');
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
    return { assistant_text: 'Text without a tool call.', choices: [] };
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