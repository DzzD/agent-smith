import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Agent } from '../src/Agent.js';
import { AgentConfig } from '../src/AgentConfig.js';
import { AgentSetting } from '../src/AgentSetting.js';
import { DbQueryAgentConfig } from '../src/app/db/queries/DbQueryAgentConfig.js';
import { OpenAiAudioSpeechSkill } from '../src/skills/beta/OpenAiAudioSpeechSkill.js';
import { AgentSmith } from '../examples/AgentSmith/AgentSmith.js';

test('exposes every database configuration key through AgentSetting', async t =>
{
  const keysRead = new Set();
  t.mock.method(DbQueryAgentConfig.prototype, 'list', async (_uuid, keys) =>
  {
    keys.forEach(key => keysRead.add(key));
    return [];
  });
  const settings = new AgentSetting({ agentUuid: 'test-agent', env: {} });
  await Promise.all([settings.agent, settings.memory, settings.client, settings.skill]);
  assert.deepEqual([...keysRead].sort(), AgentConfig.keys.sort());
});

test('speech synthesis picks up provider settings on each call', async t =>
{
  const values = new Map();
  t.mock.method(DbQueryAgentConfig.prototype, 'list', async (_uuid, keys) => keys.filter(key => values.has(key))
    .map(key => ({ key, value: values.get(key), source: 'agent' })));
  const settings = new AgentSetting({ agentUuid: 'test-agent', env: {} });
  const skill = new OpenAiAudioSpeechSkill({ settings: settings.skill.audioSpeech });
  const files = { getFiles: async () => new Map(), temp_file_create: async () => {}, appendBuffer: async () => {} };
  skill.agent = { skills: new Map([['TempFileManagerSkill', files]]) };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    const { model, voice } = JSON.parse(options.body);
    requests.push([String(url), new Headers(options.headers).get('authorization'), model, voice]);
    return new Response(Uint8Array.of(1), { headers: { 'content-type': 'audio/mpeg' } });
  });
  const args = { input: 'Hello', outputFormat: 'mp3', outputTempFileName: 'hello.mp3' };
  for (const provider of ['first', 'second'])
  {
    values.set('SKILL_OPENAI_AUDIO_SPEECH_URL', `https://${provider}.example.test/`);
    values.set('SKILL_OPENAI_AUDIO_SPEECH_API_KEY', `${provider}-key`);
    values.set('SKILL_OPENAI_AUDIO_SPEECH_MODEL', `${provider}-model`);
    values.set('SKILL_OPENAI_AUDIO_SPEECH_VOICE', `${provider}-voice`);
    await skill.open_ai_generate_speech(args);
  }
  assert.deepEqual(requests, [
    ['https://first.example.test/v1/audio/speech', 'Bearer first-key', 'first-model', 'first-voice'],
    ['https://second.example.test/v1/audio/speech', 'Bearer second-key', 'second-model', 'second-voice'],
  ]);
});

test('Agent Smith exposes configured OpenAI-compatible servers as settings change', async t =>
{
  let rows = [];
  t.mock.method(DbQueryAgentConfig.prototype, 'list', async (_uuid, keys) => rows.filter(row => keys.includes(row.key)));
  const env = {
    SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI: 'test-env-key',
    SKILL_OPENAI_CHAT_SERVER_URL_OPENAI: 'https://env.example.test',
  };
  const settings = await new AgentSetting({ agentUuid: 'test-agent', env }).prepare({ uid: 'smith' });
  const agent = new AgentSmith(settings);
  const skill = agent.skills.get('OpenAIClientSkill');
  const context = { streamId: Agent.GLOBAL_STREAM_ID };
  assert.deepEqual((await skill.open_ai_list_servers({}, context)).servers, []);

  rows = Object.entries({
    SKILL_OPENAI_CHAT_SERVER_KEY_DEEPSEEK: 'test-deepseek-key',
    SKILL_OPENAI_CHAT_SERVER_URL_DEEPSEEK: 'https://deepseek.example.test',
    SKILL_OPENAI_CHAT_SERVER_KEY_LOCAL: 'test-local-key',
    SKILL_OPENAI_CHAT_SERVER_URL_LOCAL: 'http://local.example.test:1234/',
    SKILL_OPENAI_CHAT_SERVER_KEY_MAMMOUTH: 'test-mammouth-key',
    SKILL_OPENAI_CHAT_SERVER_URL_MAMMOUTH: 'https://mammouth.example.test',
    SKILL_OPENAI_CHAT_SERVER_KEY_MISTRAL: 'test-mistral-key',
    SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL: 'https://mistral.example.test',
    SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI: 'test-openai-key',
    SKILL_OPENAI_CHAT_SERVER_URL_OPENAI: 'https://openai.example.test',
  }).map(([key, value]) => ({ key, value, source: 'agent' }));
  const { servers } = await skill.open_ai_list_servers({}, context);
  assert.deepEqual(servers.map(({ server, url }) => [server, url]), [
    ['deepseek', 'https://deepseek.example.test'],
    ['local', 'http://local.example.test:1234/'],
    ['mammouth', 'https://mammouth.example.test'],
    ['mistral', 'https://mistral.example.test'],
    ['openai', 'https://openai.example.test'],
  ]);
  rows.find(row => row.key === 'SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL').value = 'https://updated.example.test';
  assert.equal((await skill.open_ai_list_servers({}, context)).servers.find(server => server.server === 'mistral').url,
    'https://updated.example.test');
});

test('reads the HTTP listener from the loaded agent and resolves its public URL on demand', async t =>
{
  const rows = new Map([
    ['AGENT_API_PORT', 31780],
    ['AGENT_API_PUBLIC_URL', 'https://agent.example.test'],
  ]);
  const query = t.mock.method(DbQueryAgentConfig.prototype, 'list', async (uuid, keys) =>
  {
    assert.equal(uuid, 'loaded-agent');
    return keys.filter(key => rows.has(key)).map(key => ({ key, value: rows.get(key), source: 'agent' }));
  });
  const settings = new AgentSetting({ env: {
    AGENT_HTTP_HOST: '127.0.0.2',
    AGENT_API_PORT: '31781',
    AGENT_API_PUBLIC_URL: 'https://fallback.example.test',
  } });
  await settings.prepare({ uid: 'smith' });
  const agent = new Agent(settings);
  agent.skills.clear();
  agent.createOpenAIClient = () => null;
  agent.createEventManager = () => ({ agentUuid: 'loaded-agent', load: async () => {} });
  agent.createMemoryEngine = () => null;
  agent.registerHttpComponent({});
  const server = { registerService() {}, registerServerComponent() {}, async start() {}, async stop() {} };
  const createServer = t.mock.method(agent, 'createHttpServer', () => server);

  await agent.start();
  assert.deepEqual(createServer.mock.calls[0].arguments[0], { host: '127.0.0.2', port: 31780 });
  assert.deepEqual(query.mock.calls[0].arguments[1], ['AGENT_API_HOST', 'AGENT_API_PORT', 'AGENT_API_PUBLIC_URL', 'AGENT_ADMIN_API_ENABLED']);
  assert.equal(await agent.settings.agent.api.publicUrl, 'https://agent.example.test');
  rows.delete('AGENT_API_PORT');
  rows.delete('AGENT_API_PUBLIC_URL');
  assert.equal(await agent.settings.agent.api.publicUrl, 'https://fallback.example.test');
  assert.deepEqual(query.mock.calls[2].arguments[1], ['AGENT_API_PUBLIC_URL']);

  await agent.stop();
  await agent.start();
  assert.deepEqual(createServer.mock.calls[1].arguments[0], { host: '127.0.0.2', port: 31781 });
  await agent.stop();
});

test('enables and disables the administration API on a running agent', async t =>
{
  let enabled = false;
  t.mock.method(DbQueryAgentConfig.prototype, 'list', async (_uuid, keys) => keys.flatMap(key =>
    key === 'AGENT_ADMIN_API_ENABLED' ? [{ key, value: enabled, source: 'agent' }] : []));
  const settings = new AgentSetting({ env: { AGENT_ADMIN_API_ENABLED: 'true', AGENT_API_PORT: '0' } });
  await settings.prepare({ uid: 'smith' });
  const agent = new Agent(settings);
  agent.skills.clear();
  agent.createOpenAIClient = () => null;
  agent.createEventManager = () => ({ agentUuid: 'loaded-agent', load: async () => {} });
  agent.createMemoryEngine = () => null;
  t.after(() => agent.stop());

  await agent.start();
  assert.equal(agent.httpServer, null);
  enabled = true;
  const deadline = Date.now() + 7000;
  while (!agent.httpServer && Date.now() < deadline) await delay(50);
  assert.ok(agent.httpServer, 'The HTTP listener should start after enabling administration');

  const server = agent.httpServer;
  const url = `http://127.0.0.1:${server.httpServer.address().port}/agent-admin/information`;
  const checkStatus = async expected =>
  {
    const response = await fetch(url);
    assert.equal(response.status, expected);
    if (expected === 404) assert.equal(response.headers.get('x-smith-service-status'), 'disabled');
    await response.body?.cancel();
  };
  await checkStatus(403);
  enabled = false;
  await checkStatus(404);
  enabled = true;
  await checkStatus(403);
  assert.equal(agent.httpServer, server);
});

test('reads related settings together and uses environment only for missing values or an unavailable database', async t =>
{
  let rows = [
    { key: 'AGENT_OPENAI_MODEL', value: 'primary', source: 'global' },
    { key: 'AGENT_OPENAI_STREAM', value: false, source: 'agent' },
    { key: 'AGENT_OPENAI_KEY', value: '', source: 'agent' },
  ];
  let error;
  const query = t.mock.method(DbQueryAgentConfig.prototype, 'list', async (uuid, keys) =>
  {
    assert.equal(uuid, 'agent-uuid');
    if (error) throw error;
    return rows.filter(row => keys.includes(row.key));
  });
  const settings = new AgentSetting({ env: {
    AGENT_PG_DB: 'db',
    AGENT_OPENAI_URL: 'https://models.example.invalid/',
    AGENT_OPENAI_KEY: 'test-env-key',
    AGENT_OPENAI_MODEL: 'env-model',
    AGENT_OPENAI_STREAM: 'true',
    SMITH_AGENT_NAME: 'Agent from environment',
    SMITH_BROWSER_EXTENSION_ENABLED: 'true',
  } });
  assert.equal(settings.bootstrap.database.name, 'db');
  assert.equal(await settings.agent.agentName, 'Agent from environment');
  assert.equal(await settings.agent.browserExtensionEnabled, true);
  assert.equal(query.mock.callCount(), 0);

  const configured = settings.forAgent('agent-uuid');
  assert.equal(await configured.client.model.model, 'primary');
  assert.equal(query.mock.callCount(), 1);
  assert.deepEqual(query.mock.calls[0].arguments[1], ['AGENT_OPENAI_MODEL']);

  const model = await configured.client.model;
  assert.equal(query.mock.callCount(), 2);
  assert.deepEqual(query.mock.calls[1].arguments[1], [
    'AGENT_OPENAI_URL', 'AGENT_OPENAI_KEY', 'AGENT_OPENAI_MODEL', 'AGENT_OPENAI_STREAM', 'AGENT_OPENAI_MAX_CONTEXT_LENGTH',
    'AGENT_OPENAI_MESSAGE_NAMES', 'AGENT_OPENAI_OPTIONS',
  ]);
  assert.equal(configured.client.model.read, undefined);
  assert.equal(await configured.skill.matrix.url, undefined);
  assert.deepEqual(query.mock.calls[2].arguments[1], ['SKILL_MATRIX_HOMESERVER_URL']);
  await configured.skill.matrix;
  assert.equal(query.mock.callCount(), 4);
  assert.deepEqual(query.mock.calls[3].arguments[1], [
    'SKILL_MATRIX_HOMESERVER_URL', 'SKILL_MATRIX_USERNAME', 'SKILL_MATRIX_PASSWORD', 'SKILL_MATRIX_ACCESS_TOKEN',
    'SKILL_MATRIX_DEVICE_ID', 'SKILL_MATRIX_STORAGE_PATH', 'SKILL_MATRIX_AUTO_ACCEPT_INVITES',
  ]);
  assert.deepEqual(model, {
    url: 'https://models.example.invalid/', apiKey: '', model: 'primary', stream: false, maxContextSize: undefined,
    includeMessageNames: undefined, options: undefined,
  });

  rows.push(
    { key: 'AGENT_OPENAI_URL', value: '', source: 'global' },
    { key: 'AGENT_NAME', value: null, source: 'global' },
    { key: 'AGENT_BROWSER_EXTENSION_ENABLED', value: false, source: 'global' },
  );
  assert.equal(await configured.client.model.url, 'https://models.example.invalid/');
  assert.equal(await configured.agent.agentName, 'Agent from environment');
  assert.equal(await configured.agent.browserExtensionEnabled, false);

  const agent = new Agent(await configured.prepare({ uid: 'smith', name: 'Default agent name' }));
  assert.equal(agent.settings, configured);
  assert.equal(agent.agentUid, 'smith');
  assert.equal(agent.openAIModel, 'primary');
  assert.equal(agent.openAIStream, false);
  const client = await agent.getModelClient();
  assert.equal(client.request.model, 'primary');
  assert.equal(client.includeMessageNames, true);
  assert.deepEqual(agent.getModelCallOptions(), { tool_choice: 'auto', parallel_tool_calls: true, temperature: 1, reasoning_effort: 'low' });
  rows.push({ key: 'AGENT_OPENAI_OPTIONS', value: { temperature: 0, parallel_tool_calls: false }, source: 'global' });
  assert.equal(await agent.getModelClient(), client);
  assert.deepEqual(agent.getModelCallOptions(), { temperature: 0, parallel_tool_calls: false });
  rows.push({ key: 'AGENT_OPENAI_MESSAGE_NAMES', value: false, source: 'global' });
  assert.equal((await agent.getModelClient()).includeMessageNames, false);
  rows[rows.length - 1] = { key: 'AGENT_OPENAI_MESSAGE_NAMES', value: true, source: 'agent' };
  assert.equal((await agent.getModelClient()).includeMessageNames, true);
  assert.equal(agent.name, 'Agent from environment');
  rows = [
    { key: 'AGENT_OPENAI_MODEL', value: 'updated', source: 'agent' },
    { key: 'AGENT_NAME', value: 'Updated name', source: 'agent' },
    { key: 'AGENT_OPENAI_MAX_CONTEXT_LENGTH', value: 4096, source: 'agent' },
    { key: 'AGENT_EVENT_MAX_SIZE', value: 700, source: 'agent' },
    { key: 'AGENT_MEMORY_MAX_RETENTION_MS', value: 2500, source: 'agent' },
    { key: 'AGENT_TIME_ZONE', value: 'Europe/Paris', source: 'agent' },
  ];
  assert.equal((await agent.getModelClient()).request.model, 'updated');
  assert.equal(agent.name, 'Updated name');
  assert.equal(configured.runtime.state.name, 'Updated name');
  assert.equal(agent.maxContextSize, 4096);
  assert.equal(agent.memoryMaxRetentionMs, 2500);
  assert.equal(agent.timeZone, 'Europe/Paris');
  assert.equal(await configured.readEventLimit(), 700);
  assert.equal(client.request.model, 'primary');

  error = Object.assign(new Error('PostgreSQL unavailable'), { code: 'ECONNREFUSED' });
  assert.equal(await configured.client.model.model, 'env-model');
  error = Object.assign(new Error('Invalid SQL'), { code: '42601' });
  await assert.rejects(() => configured.client.model.model, { code: '42601' });
});
