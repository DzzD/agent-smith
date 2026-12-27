import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Agent } from '../src/Agent.js';
import { AgentSetting } from '../src/AgentSetting.js';
import { OpenAIChatCompletion } from '../src/net/client/openai/OpenAIChatCompletion.js';
import { OpenAIClientSkill } from '../src/skills/beta/OpenAIClientSkill.js';

test('OpenAIClientSkill queries live model metadata without registering models', async (contextTest) =>
{
  const skill = new OpenAIClientSkill();
  skill.registerServer('catalog', { apiKey: 'test-key', url: 'https://example.test/v1/' });
  skill.registerModel('catalog', 'local-only', { endpoints: ['chatCompletion'] });
  const models = [
    { id: 'chat-model', pricing: { input: '0.000001', output: '0.000003' }, context_length: 64000, capabilities: { chat: true } },
    { id: 'embedding-model', owned_by: 'provider' },
  ];
  const fetch = contextTest.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    assert.equal(url, 'https://example.test/v1/models');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer test-key');
    return Response.json({ object: 'list', data: models });
  });

  const context = { streamId: 'catalog-test-stream' };
  const before = await skill.open_ai_list_models({ server: 'catalog' }, context);
  const catalog = await skill.open_ai_query_server_models({ server: 'catalog' }, context);
  assert.equal(catalog.count, 2);
  assert.deepEqual(catalog.models, models);
  const filtered = await skill.open_ai_query_server_models({ server: 'catalog', modelId: 'chat-model' }, context);
  assert.equal(filtered.count, 1);
  assert.deepEqual(filtered.models, [models[0]]);
  assert.deepEqual(await skill.open_ai_list_models({ server: 'catalog' }, context), before);
  await assert.rejects(skill.open_ai_query_server_models({ server: 'missing' }, context), /not registered/);
  assert.equal(fetch.mock.callCount(), 2);

  const imported = await skill.open_ai_load_server_models({ server: 'catalog', chatCompletionOnly: false }, context);
  assert.deepEqual(imported.registered, ['catalog-chat-model', 'catalog-embedding-model']);
  assert.equal(fetch.mock.callCount(), 3);
});

test('OpenAIClientSkill reads LiteLLM model info without exposing routing configuration', async (contextTest) =>
{
  const skill = new OpenAIClientSkill();
  skill.registerServer('litellm', { apiKey: 'test-key', url: 'https://example.test/proxy/v1/' });
  const modelInfo = { input_cost_per_token: 0, output_cost_per_token: 0.000003, max_input_tokens: 64000, supports_vision: true };
  const fetch = contextTest.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    assert.equal(url, 'https://example.test/proxy/model/info');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer test-key');
    return Response.json({ data: [
      { model_name: 'public-model', model_info: { ...modelInfo, internal: 'private' }, litellm_params: { api_key: 'private' } },
      { model_name: 'other-model', model_info: {} },
    ] });
  });

  const context = { streamId: 'catalog-test-stream' };
  const args = { server: 'litellm', endpoint: '/model/info' };
  const catalog = await skill.open_ai_query_server_models(args, context);
  assert.equal(catalog.count, 2);
  assert.deepEqual(catalog.models, [{ id: 'public-model', model_info: modelInfo }, { id: 'other-model', model_info: {} }]);
  const filtered = await skill.open_ai_query_server_models({ ...args, modelId: 'public-model' }, context);
  assert.deepEqual(filtered.models, [catalog.models[0]]);
  assert.deepEqual((await skill.open_ai_list_models({ server: 'litellm' }, context)).models, []);
  await assert.rejects(skill.open_ai_query_server_models({ ...args, endpoint: '/settings' }, context), /catalog endpoint/);
  assert.equal(fetch.mock.callCount(), 2);
});

test('OpenAIChatCompletion logs message character and estimated token counts with the role', () =>
{
  const client = new OpenAIChatCompletion({ apiKey: 'test-key', averageCharsPerToken: 4 });
  const message = { role: 'user', content: 'Hello' };
  const logs = [];
  const originalConsoleDebug = console.debug;

  console.debug = (...args) => logs.push(args.join(' '));

  try
  {
    client.logMessages([message]);
  }
  finally
  {
    console.debug = originalConsoleDebug;
  }

  const messageChars = JSON.stringify(message).length;

  assert.ok(logs.includes(`role: user | chars: ${messageChars} | tokens: ~${Math.ceil(messageChars / 4)}`));
});

test('OpenAIChatCompletion can send a prompt without logging it', async (contextTest) =>
{
  const client = new OpenAIChatCompletion({ apiKey: 'test-key', logPrompt: false });
  const logMessages = contextTest.mock.method(client, 'logMessages');
  const postJson = contextTest.mock.method(client, 'postJson', async () => ({
    payload: { choices: [{ message: { role: 'assistant', content: 'Done' } }] },
  }));

  await client.generate({ input: 'Private test context' });

  assert.equal(logMessages.mock.callCount(), 0);
  assert.equal(postJson.mock.calls[0].arguments[1].messages[0].content, 'Private test context');
});

test('Agent omits message names only when disabled, preserving tool function names', async (contextTest) =>
{
  const toolCall = { id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{}' } };
  const messages = [
    { role: 'user', name: 'participant', content: 'Hello' },
    { role: 'assistant', name: 'assistant', tool_calls: [toolCall] },
    { role: 'tool', name: 'lookup', tool_call_id: 'call_1', content: 'Result' },
  ];
  const tools = [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } }];
  const fetch = contextTest.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { role: 'assistant', content: 'Done' } }] }));
  contextTest.mock.method(console, 'debug', () => {});

  for (const value of [undefined, 'false', 'true'])
  {
    const settings = new AgentSetting({ env: { AGENT_OPENAI_URL: 'https://example.test/', AGENT_OPENAI_MESSAGE_NAMES: value } });
    const agent = new Agent(await settings.prepare());
    await (await agent.getModelClient()).generate({ input: messages, tools });
  }

  const [defaultRequest, disabledRequest, enabledRequest] = fetch.mock.calls.map(call => JSON.parse(call.arguments[1].body));
  assert.deepEqual(defaultRequest.messages.map(message => message.name), ['participant', 'assistant', 'lookup']);
  assert.ok(disabledRequest.messages.every(message => !Object.hasOwn(message, 'name')));
  assert.deepEqual(disabledRequest.messages[1].tool_calls, [toolCall]);
  assert.equal(disabledRequest.messages[2].tool_call_id, toolCall.id);
  assert.equal(disabledRequest.tools[0].function.name, 'lookup');
  assert.deepEqual(enabledRequest.messages, defaultRequest.messages);
});

test('Agent uses a separate memory client without logging memory prompts or responses', async (contextTest) =>
{
  const settings = new AgentSetting({ env: {
    AGENT_OPENAI_KEY: 'test-key', AGENT_OPENAI_MODEL: 'agent-model',
    AGENT_MEMORY_MODEL_URL: 'https://memory.example.test/', AGENT_MEMORY_MODEL_NAME: 'memory-model',
  } });
  const agent = new Agent(await settings.prepare());
  const debug = contextTest.mock.method(console, 'debug', () => {});
  const payload = {
    choices: [{ message: { role: 'assistant', content: '{"fact":null}' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 42, completion_tokens: 5 },
  };
  const fetch = contextTest.mock.method(globalThis, 'fetch', async () => Response.json(payload));

  await agent.createOpenAIClient().generate({ instructions: 'Agent instructions', input: 'Conversation context' });
  const logs = debug.mock.calls.map(({ arguments: [text] }) => text);
  assert.ok(logs.some((text) => text.includes('OPENAI MESSAGES')));
  assert.ok(logs.includes('Agent instructions'));
  assert.ok(logs.includes('Conversation context'));
  const engine = agent.createMemoryEngine();
  contextTest.after(() => engine.stop());
  await engine.start();
  const event = { type: 'input_message', channel: 'webchat', stream: 'demo', content: 'Memory input' };
  engine.injectEvent(event);
  await setImmediate();

  const foreground = JSON.parse(fetch.mock.calls[0].arguments[1].body);
  const { messages, model } = JSON.parse(fetch.mock.calls[1].arguments[1].body);
  assert.equal(foreground.model, agent.openAIModel);
  assert.equal(model, 'memory-model');
  assert.deepEqual(JSON.parse(messages.at(-1).content), { event: { ...event, topic: 'unknown topic' } });
  assert.equal(debug.mock.callCount(), logs.length);
});

test('OpenAIChatCompletion reconstructs streamed responses and measures TTFT and throughput', async () =>
{
  const client = new OpenAIChatCompletion({ apiKey: 'test-key', stream: true });
  const originalFetch = globalThis.fetch;
  let requestBody;

  globalThis.fetch = async (url, options) =>
  {
    requestBody = JSON.parse(options.body);
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(options.headers.Accept, 'text/event-stream');

    const events = [
      { id: 'completion-1', model: 'test-model', choices: [{ index: 0, delta: { role: 'assistant', content: 'Hello ' } }] },
      { choices: [{ index: 0, delta: { content: 'world', reasoning_content: 'Reason' } }] },
      { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'send_', arguments: '{"text":' } }] } }] },
      { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { name: 'message', arguments: '"ok"}' } }] }, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, prompt_tokens_details: { cached_tokens: 0 } } },
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, prompt_tokens_details: { cached_tokens: 6 } } },
    ];
    const streamBody = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}data: [DONE]\n\n`;

    return new Response(streamBody, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'x-response-cost': '0.01' } });
  };

  try
  {
    const response = await client.generate({ input: 'Test' });

    assert.equal(requestBody.stream, true);
    assert.deepEqual(requestBody.stream_options, { include_usage: true });
    assert.equal(response.request.stream, undefined);
    assert.equal(response.assistant_text, 'Hello world');
    assert.equal(response.choices[0].message.reasoning_content, 'Reason');
    assert.deepEqual(response.choices[0].message.tool_calls, [{
      id: 'call_1', type: 'function', function: { name: 'send_message', arguments: '{"text":"ok"}' },
    }]);
    assert.deepEqual(response.usage, {
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      prompt_tokens_details: { cached_tokens: 6 },
    });
    assert.equal(response.cost, 0.01);
    assert.equal(response.metrics.streaming, true);
    assert.equal(Number.isFinite(response.metrics.durationMs), true);
    assert.equal(Number.isFinite(response.metrics.timeToFirstTokenMs), true);
    assert.equal(Number.isFinite(response.metrics.outputTokensPerSecond), true);
  }
  finally
  {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAIChatCompletion measures throughput until the stream completes', async () =>
{
  const client = new OpenAIChatCompletion({ apiKey: 'test-key', stream: true });
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async () =>
  {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller)
      {
        controller.enqueue(encoder.encode('data: {"choices":[{"index":0,"delta":{"content":"Hello"}}]}\n\n'));
        await new Promise(resolve => setTimeout(resolve, 50));
        controller.enqueue(encoder.encode('data: {"choices":[],"usage":{"completion_tokens":10}}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });

    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };

  try
  {
    const response = await client.generate({ input: 'Test' });

    assert.ok(response.metrics.outputTokensPerSecond >= 100);
    assert.ok(response.metrics.outputTokensPerSecond <= 300);
  }
  finally
  {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAIClientSkill exposes streaming for chat completions', async () =>
{
  const skill = new OpenAIClientSkill();
  let clientOptions;

  const chatCompletionTool = skill.tools.find((tool) => tool.name === 'open_ai_call_chat_completion');
  assert.deepEqual(chatCompletionTool.parameters.properties.stream.type, ['boolean', 'null']);
  assert.equal(chatCompletionTool.parameters.required.includes('prompt'), false);

  skill.chatCompletionFactory = (options) =>
  {
    clientOptions = options;

    return {
      async generate()
      {
        return {
          assistant_text: 'Streamed response',
          metrics: { streaming: true, timeToFirstTokenMs: 10, outputTokensPerSecond: 50 },
        };
      },
    };
  };

  skill.registerServer('test', { apiKey: 'test-key', url: 'https://example.test/' });
  skill.registerModel('test', 'stream-model', { endpoints: ['chatCompletion'] });

  const result = await skill.open_ai_call_chat_completion({
    prompt: 'Hello',
    model: 'test-stream-model',
    stream: true,
    timeoutMs: null,
  }, { streamId: Agent.GLOBAL_STREAM_ID });

  assert.equal(clientOptions.stream, true);
  assert.equal(result.response.metrics.streaming, true);
  assert.equal(result.response.metrics.timeToFirstTokenMs, 10);
  assert.equal(result.response.metrics.outputTokensPerSecond, 50);
});

test('OpenAIClientSkill sends a temporary text file to chat completion without an inline prompt', async () =>
{
  const skill = new OpenAIClientSkill();
  let generateOptions;

  skill.agent = {
    skills: new Map([['TempFileManagerSkill', {
      async temp_file_read()
      {
        return 'Large chat prompt';
      },
    }]]),
  };
  skill.chatCompletionFactory = () => ({
    async generate(options)
    {
      generateOptions = options;
      return { assistant_text: 'Chat response' };
    },
  });
  skill.registerServer('test', { apiKey: 'test-key', url: 'https://example.test/' });
  skill.registerModel('test', 'chat-model', { endpoints: ['chatCompletion'] });

  const result = await skill.open_ai_call_chat_completion({
    model: 'test-chat-model',
    inputTempFileNames: ['prompts/large.txt'],
  }, { streamId: Agent.GLOBAL_STREAM_ID });

  assert.equal(generateOptions.input, 'Input file: prompts/large.txt\nLarge chat prompt');
  assert.deepEqual(result.files.inputTempFileNames, ['prompts/large.txt']);
});

test('OpenAIClientSkill forwards explicit chat messages and cache metadata unchanged', async (contextTest) =>
{
  const skill = new OpenAIClientSkill();
  const context = { streamId: Agent.GLOBAL_STREAM_ID };
  const model = 'test-chat-model';
  const cacheControl = { type: 'ephemeral' };
  const prefix = [{ role: 'system', content: [{ type: 'text', text: 'Stable document. '.repeat(600), cache_control: cacheControl }] }];
  const messages = [...prefix, { role: 'user', content: 'First question?' }];
  const secondMessages = [...prefix, { role: 'user', content: 'Another question?' }];
  const fetch = contextTest.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ message: { role: 'assistant', content: 'Done' } }],
  }));
  contextTest.mock.method(console, 'debug', () => {});
  skill.registerServer('test', { apiKey: 'test-key', url: 'https://example.test/' });
  skill.registerModel('test', 'chat-model', { endpoints: ['chatCompletion'] });

  await skill.open_ai_call_chat_completion({
    model, prompt: 'Ignored prompt', instructions: 'Ignored instructions', request: { messages, cache_control: cacheControl },
  }, context);
  await skill.open_ai_call_chat_completion({ model, request: { messages: secondMessages, cache_control: cacheControl } }, context);

  const [first, second] = fetch.mock.calls.map(({ arguments: [, options] }) => JSON.parse(options.body));
  assert.deepEqual(first.messages, messages);
  assert.deepEqual(second.messages, secondMessages);
  assert.equal(JSON.stringify(first.messages[0]), JSON.stringify(second.messages[0]));
  assert.deepEqual(first.cache_control, cacheControl);
  assert.deepEqual(second.cache_control, cacheControl);
  await assert.rejects(skill.open_ai_call_chat_completion({ model, request: { messages: [] } }, context), /non-empty array/);
  await assert.rejects(skill.open_ai_call_chat_completion({ model, inputTempFileNames: ['document.txt'], request: { messages } }, context),
    /cannot be combined/);
});

test('OpenAIClientSkill can send a stable document prefix without file headers', async (contextTest) =>
{
  const skill = new OpenAIClientSkill();
  const document = 'Stable document. '.repeat(600);
  const fetch = contextTest.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ message: { role: 'assistant', content: 'Done' } }],
  }));
  contextTest.mock.method(console, 'debug', () => {});
  skill.agent = { skills: new Map([['TempFileManagerSkill', {
    async temp_file_read()
    {
      return document;
    },
  }]]) };
  skill.registerServer('test', { apiKey: 'test-key', url: 'https://example.test/' });
  skill.registerModel('test', 'chat-model', { endpoints: ['chatCompletion'] });
  const context = { streamId: Agent.GLOBAL_STREAM_ID };
  const options = { model: 'test-chat-model', inputTempFilesBeforePrompt: true, includeInputFileHeaders: false };

  await skill.open_ai_call_chat_completion({ ...options, inputTempFileNames: ['first.txt'], prompt: 'First question?' }, context);
  await skill.open_ai_call_chat_completion({ ...options, inputTempFileNames: ['second.txt'], prompt: 'Another question?' }, context);

  const [first, second] = fetch.mock.calls.map(({ arguments: [, request] }) => JSON.parse(request.body).messages);
  assert.deepEqual(first, [{ role: 'user', content: `${document}\n\nFirst question?` }]);
  assert.deepEqual(second, [{ role: 'user', content: `${document}\n\nAnother question?` }]);
});
