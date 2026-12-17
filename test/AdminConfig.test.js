import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import { AgentConfig } from '../src/AgentConfig.js';
import { AgentAccount } from '../src/app/db/models/AgentAccount.js';
import { AgentImage } from '../src/app/db/models/AgentImage.js';
import { AgentAgent } from '../src/app/db/models/AgentAgent.js';
import { AgentAgentConfig } from '../src/app/db/models/AgentAgentConfig.js';
import { AgentGlobalConfig } from '../src/app/db/models/AgentGlobalConfig.js';
import { DbManager } from '../src/app/db/DbManager.js';
import { DbConnector } from '../src/app/db/DbConnector.js';
import { DbQueryAgentConfig } from '../src/app/db/queries/DbQueryAgentConfig.js';
import { AdminSession } from '../src/admin/db/models/AdminSession.js';
import { AdminAgentConnection } from '../src/admin/db/models/AdminAgentConnection.js';
import { DbQueryAdminAgentOrder } from '../src/admin/db/queries/DbQueryAdminAgentOrder.js';
import { AdminConfigGroup } from '../src/admin/db/models/AdminConfigGroup.js';
import { AdminUser } from '../src/admin/db/models/AdminUser.js';
import { DbQueryAdminAgents } from '../src/admin/db/queries/DbQueryAdminAgents.js';
import { DbQueryAdminLocalAgents } from '../src/admin/db/queries/DbQueryAdminLocalAgents.js';
import { DbQueryAdminAgentConfig } from '../src/admin/db/queries/DbQueryAdminAgentConfig.js';
import { AdminServer } from '../src/admin/server/AdminServer.js';
import { AgentHttpServer } from '../src/app/server/AgentHttpServer.js';
import { AgentAdminServerComponent } from '../src/app/server/components/AgentAdminServerComponent.js';
import { Data } from '../src/admin/public/js/io/Data.js';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

test('configuration reads mapped models and clears missing joins between rows', async t =>
{
  const dbRows = [
    {
      setting: { key: 'AGENT_OPENAI_STREAM', description: 'Streaming', group_key: 'models' },
      global_config: { key: 'AGENT_OPENAI_STREAM', value: true },
      agent_config: { key: 'AGENT_OPENAI_STREAM', value: false },
      has_global_value: true, group_label: 'Agent : Model', group_order: 20,
    },
    {
      setting: { key: 'AGENT_OPENAI_URL', description: 'Model endpoint', group_key: 'models' },
      global_config: { key: 'AGENT_OPENAI_URL', value: '' },
      agent_config: {},
      has_global_value: true, group_label: 'Agent : Model', group_order: 20,
    },
    {
      setting: { key: 'LOCAL_ONLY', description: 'Agent setting', group_key: null },
      global_config: {},
      agent_config: { key: 'LOCAL_ONLY', value: 0 },
      has_global_value: false, group_label: null,
    },
    {
      setting: { key: 'GLOBAL_NULL', description: 'Explicit JSON null', group_key: null },
      global_config: { key: 'GLOBAL_NULL', value: null },
      agent_config: {},
      has_global_value: true, group_label: null,
    },
  ];
  t.mock.method(DbManager, 'getConnector', () => new DbConnector());
  t.mock.method(DbManager, 'getClient', async () => ({ query: async () => ({ rows: dbRows }) }));
  const query = new DbQueryAdminAgentConfig();
  assert.ok(query.globalConfig instanceof AgentGlobalConfig);
  assert.ok(query.agentConfig instanceof AgentAgentConfig);
  const rows = await query.list('11111111-2222-4333-8444-555555555555');
  assert.deepEqual(rows.map(row => [row.key, row.source, row.value, row.isGlobal, row.globalValue, row.hasGlobalValue]), [
    ['AGENT_OPENAI_STREAM', 'agent', false, true, true, true],
    ['AGENT_OPENAI_URL', 'global', '', true, '', true],
    ['LOCAL_ONLY', 'agent', 0, false, null, false],
    ['GLOBAL_NULL', 'global', null, true, null, true],
  ]);
  assert.deepEqual(rows[1].group, { key: 'models', label: 'Agent : Model', displayOrder: 20 });
  assert.equal(rows[2].group, null);
});

test('admin HTTP serves AppCore, enforces session permissions and masks configuration secrets', async (t) =>
{
  const uuid = '11111111-2222-4333-8444-555555555555';
  const admin = { uuid, login: 'admin', is_admin: true };
  const token = 'a'.repeat(64);
  const viewer = 'b'.repeat(64);
  let override;
  const agentSettings = [];
  const globalSettings = [];
  const removedGlobals = [];
  let globalValue = 'global-model';
  t.mock.method(AdminUser.prototype, 'authenticate', async () => admin);
  t.mock.method(AdminUser.prototype, 'updateProfile', async (actorUuid, profile, sessionHash) =>
  {
    assert.equal(actorUuid, uuid);
    assert.equal(sessionHash, AdminSession.hashToken(viewer));
    return { uuid, login: 'viewer', displayName: profile.displayName, is_admin: false };
  });
  const removed = [];
  t.mock.method(AdminUser.prototype, 'deleteAccount', async (actorUuid, targetUuid) =>
  {
    if (actorUuid === targetUuid) return false;
    removed.push(targetUuid);
    return true;
  });
  t.mock.method(AdminSession.prototype, 'create', async () => token);
  t.mock.method(AdminSession.prototype, 'revoke', async () => {});
  t.mock.method(AdminSession.prototype, 'findUser', async value => value === token ? admin : value === viewer ? { ...admin, is_admin: false } : null);
  t.mock.method(DbQueryAdminAgents.prototype, 'list', async () => [{ uuid, uid: 'smith', name: 'Smith' }]);
  t.mock.method(DbQueryAgentConfig.prototype, 'list', async (agentUuid, keys) => [
    { key: 'AGENT_OPENAI_MODEL', description: 'Modèle', value: agentUuid && override !== undefined ? override : globalValue,
      source: agentUuid && override !== undefined ? 'agent' : 'global', global_value: globalValue, has_global_value: true,
      group_key: 'models', group_label: 'Agent : Model' },
    { key: 'AGENT_OPENAI_KEY', description: 'Clé', value: 'secret-fixture', source: 'global',
      global_value: 'global-secret-fixture', has_global_value: true },
  ].filter(row => !keys || keys.includes(row.key)));
  t.mock.method(AgentAgentConfig.prototype, 'set', async (agentUuid, key, value, { description }) =>
  {
    if (key === 'AGENT_OPENAI_MODEL') override = value;
    else agentSettings.push({ agentUuid, key, value, description });
  });
  t.mock.method(AgentGlobalConfig.prototype, 'set', async (key, description, value) => { globalSettings.push({ key, description, value }); });
  t.mock.method(AgentGlobalConfig.prototype, 'remove', async key => { removedGlobals.push(key); });
  t.mock.method(AgentAgentConfig.prototype, 'reset', async () => { override = undefined; });
  t.mock.method(AgentGlobalConfig.prototype, 'setValue', async (key, value) =>
  {
    assert.equal(key, 'AGENT_OPENAI_MODEL');
    globalValue = value;
    return true;
  });

  const server = new AdminServer();
  await server.start('127.0.0.1', 0);
  t.after(() => server.stop());
  const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
  for (const resource of ['', 'app/js/Application.js', 'app/js/Component.js', 'app/js/Loader.js', 'app/css/theme.css', 'app/css/application.css', 'app/css/styles.css', 'core/js/CoreApplication.js', 'application.tpl.html',
    'core/assets/icons/feather/info.svg', 'core/assets/icons/feather/settings.svg',
    'components/configuration/ConfigScreen.js', 'components/config-grid/config-grid-component.tpl.html',
    'components/config-groups/ConfigGroupsPopup.js', 'components/config-groups/config-groups-popup.tpl.html',
    'components/config-groups/config-groups-popup.css', 'core/assets/icons/feather/edit-2.svg', 'core/assets/icons/feather/layers.svg',
    'app/js/Window.js', 'core/tpl/window.tpl.html', 'components/base/admin-popup.css',
    'components/profile/ProfilePopup.js', 'components/users/UsersPopup.js', 'components/users/users-screen.css',
    'app/js/SelectComponent.js', 'app/css/select-component.css', 'core/tpl/select-component.tpl.html'])
  {
    const response = await fetch(base + resource);
    assert.equal(response.status, 200, resource);
    await response.arrayBuffer();
  }
  assert.equal((await fetch(base + 'admin/', { redirect: 'manual' })).status, 404);
  assert.equal((await fetch(base + 'admin/api/config')).status, 404);
  assert.equal((await fetch(base + 'api/config')).status, 401);
  const commonHeaders = { 'content-type': 'application/json', 'x-smith-admin': '1' };
  const login = await fetch(base + 'api/session', { method: 'POST', headers: commonHeaders, body: '{}' });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /; Path=\/;/);
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const auth = { ...commonHeaders, cookie };
  const prefixedServer = new AdminServer({ basePath: '/tools/admin/' });
  await prefixedServer.start('127.0.0.1', 0);
  t.after(() => prefixedServer.stop());
  const prefixedOrigin = `http://127.0.0.1:${prefixedServer.httpServer.address().port}`;
  const redirect = await fetch(`${prefixedOrigin}/tools/admin?test=1`, { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/tools/admin/?test=1');
  for (const resource of ['', 'app/js/Application.js', 'core/assets/icons/feather/info.svg'])
  {
    const response = await fetch(`${prefixedOrigin}/tools/admin/${resource}`);
    assert.equal(response.status, 200, resource);
    await response.arrayBuffer();
  }
  assert.equal((await fetch(`${prefixedOrigin}/api/config`)).status, 404);
  assert.equal((await fetch(`${prefixedOrigin}/tools/admin/api/config`)).status, 401);
  const prefixedLogin = await fetch(`${prefixedOrigin}/tools/admin/api/session`, { method: 'POST', headers: commonHeaders, body: '{}' });
  assert.equal(prefixedLogin.status, 200);
  const prefixedCookie = prefixedLogin.headers.get('set-cookie');
  assert.match(prefixedCookie, /; Path=\/tools\/admin;/);
  const prefixedAuth = { ...commonHeaders, cookie: prefixedCookie.split(';')[0] };
  assert.equal((await fetch(`${prefixedOrigin}/tools/admin/api/config`, { headers: prefixedAuth })).status, 200);
  const prefixedLogout = await fetch(`${prefixedOrigin}/tools/admin/api/session`, { method: 'DELETE', headers: prefixedAuth });
  assert.equal(prefixedLogout.status, 204);
  assert.match(prefixedLogout.headers.get('set-cookie'), /; Path=\/tools\/admin;/);

  const profile = await fetch(base + 'api/profile', {
    method: 'PATCH', headers: { ...auth, cookie: `smith_admin_session=${viewer}` },
    body: JSON.stringify({ displayName: 'New display name', uuid: 'ignored' }),
  });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).displayName, 'New display name');
  const userUuid = '33333333-4444-4555-8666-777777777777';
  assert.equal((await fetch(base + `api/users/${userUuid}`, {
    method: 'DELETE', headers: { ...auth, cookie: `smith_admin_session=${viewer}` },
  })).status, 403);
  assert.equal((await fetch(base + `api/users/${uuid}`, { method: 'DELETE', headers: auth })).status, 409);
  assert.equal((await fetch(base + `api/users/${userUuid}`, { method: 'DELETE', headers: auth })).status, 204);
  assert.deepEqual(removed, [userUuid]);
  const config = await (await fetch(base + 'api/config', { headers: auth })).json();
  assert.equal(config.find(row => row.secret).value, null);
  assert.equal(config.find(row => row.secret).globalValue, null);
  assert.equal(config.find(row => row.secret).hasGlobalValue, true);
  assert.equal(JSON.stringify(config).includes('secret-fixture'), false);
  assert.ok(config.every(row => !Object.hasOwn(row, 'environmentValue') && !Object.hasOwn(row, 'hasEnvironmentValue')));

  const endpoint = `${base}api/agents/${uuid}/config/AGENT_OPENAI_MODEL`;
  const body = JSON.stringify({ value: '' });
  assert.equal((await fetch(endpoint, { method: 'PUT', headers: { ...auth, cookie: `smith_admin_session=${viewer}` }, body })).status, 403);
  assert.equal((await fetch(endpoint, { method: 'PUT', headers: auth, body })).status, 204);
  assert.equal(override, '');
  const agentConfig = await (await fetch(base + `api/agents/${uuid}/config`, { headers: auth })).json();
  const model = agentConfig.find(row => row.key === 'AGENT_OPENAI_MODEL');
  assert.deepEqual([model.source, model.value, model.globalValue], ['agent', '', 'global-model']);
  assert.deepEqual(model.group, { key: 'models', label: 'Agent : Model' });
  assert.deepEqual(config.find(row => row.key === model.key).group, model.group);
  assert.equal((await fetch(endpoint, { method: 'DELETE', headers: auth })).status, 204);
  assert.equal(override, undefined);

  const globalEndpoint = base + 'api/config/AGENT_OPENAI_MODEL';
  assert.equal((await fetch(globalEndpoint, { method: 'PATCH', headers: { ...auth, cookie: `smith_admin_session=${viewer}` }, body })).status, 403);
  assert.equal((await fetch(globalEndpoint, { method: 'PATCH', headers: auth, body })).status, 204);
  const saved = await (await fetch(base + 'api/config', { headers: auth })).json();
  assert.deepEqual(saved.filter(row => row.key === 'AGENT_OPENAI_MODEL').map(row => [row.description, row.globalValue]), [['Modèle', '']]);
  assert.equal((await fetch(globalEndpoint, { method: 'PATCH', headers: auth, body: JSON.stringify({ unset: true }) })).status, 204);
  assert.equal(globalValue, undefined);
  const customEndpoint = `${base}api/agents/${uuid}/config/LOCAL_ONLY`;
  const customBody = JSON.stringify({ value: false, description: 'Agent-specific setting' });
  assert.equal((await fetch(customEndpoint, { method: 'PUT', headers: auth, body: customBody })).status, 204);
  assert.deepEqual(agentSettings, [{ agentUuid: uuid, key: 'LOCAL_ONLY', value: false, description: 'Agent-specific setting' }]);
  const chatKey = 'SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI';
  const chatBody = JSON.stringify({ value: 'test-key' });
  assert.equal((await fetch(base + 'api/config/' + chatKey, { method: 'PUT', headers: auth, body: chatBody })).status, 204);
  const chatUrl = 'SKILL_OPENAI_CHAT_SERVER_URL_OPENAI';
  assert.equal((await fetch(base + 'api/config/' + chatUrl, { method: 'PUT', headers: auth,
    body: JSON.stringify({ value: 'https://openai.example.test' }) })).status, 204);
  assert.deepEqual(globalSettings, [
    { key: chatKey, description: '', value: 'test-key' },
    { key: chatUrl, description: '', value: 'https://openai.example.test' },
  ]);
  assert.equal((await fetch(base + `api/agents/${uuid}/config/${chatKey}`, { method: 'PUT', headers: auth, body: chatBody })).status, 204);
  assert.equal((await fetch(globalEndpoint, { method: 'DELETE', headers: { ...auth, cookie: `smith_admin_session=${viewer}` } })).status, 403);
  assert.equal((await fetch(globalEndpoint, { method: 'DELETE', headers: auth })).status, 204);
  assert.deepEqual(removedGlobals, ['AGENT_OPENAI_MODEL']);
});

test('configuration group routes are admin-only and support assignment without a setting value', async t =>
{
  t.mock.method(AdminSession.prototype, 'findUser', async token => ({ is_admin: token === 'admin' }));
  const groups = new Map([['models', 'Models']]);
  const assignments = [];
  const duplicateLabel = Object.assign(new Error('Query failed'), { originalError: { code: '23505', constraint: 'config_group_label_unique' } });
  t.mock.method(AdminConfigGroup.prototype, 'list', async () => Array.from(groups, ([key, label]) => ({ key, label })));
  t.mock.method(AdminConfigGroup.prototype, 'create', async label =>
  {
    if (label === 'Models') throw duplicateLabel;
    groups.set('custom', label);
    return { key: 'custom', label };
  });
  t.mock.method(AdminConfigGroup.prototype, 'rename', async (key, label) =>
  {
    if (key === 'custom' && label === 'Models') throw duplicateLabel;
    return groups.has(key) && Boolean(groups.set(key, label));
  });
  t.mock.method(AdminConfigGroup.prototype, 'move', async (key, direction) =>
  {
    if (!groups.has(key)) return null;
    assert.deepEqual([key, direction], ['custom', 'up']);
    return [{ key, label: groups.get(key) }, { key: 'models', label: groups.get('models') }];
  });
  t.mock.method(AdminConfigGroup.prototype, 'remove', async key => groups.delete(key));
  t.mock.method(AdminConfigGroup.prototype, 'assign', async (key, groupKey) =>
  {
    if (groupKey !== null && !groups.has(groupKey)) return false;
    assignments.push([key, groupKey]);
    return true;
  });
  const server = new AdminServer();
  await server.start('127.0.0.1', 0);
  t.after(() => server.stop());
  const origin = `http://127.0.0.1:${server.httpServer.address().port}/api/`;
  const request = (path, method = 'GET', body, role = 'admin') => fetch(origin + path, { method, body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-smith-admin': '1', cookie: `smith_admin_session=${role}` } });
  const assignment = 'config/AGENT_OPENAI_MODEL/group';
  assert.equal((await request('config-groups', 'GET', undefined, 'viewer')).status, 403);
  assert.equal((await request('config-groups', 'POST', { label: 'Custom' }, 'viewer')).status, 403);
  assert.equal((await request(assignment, 'PUT', { groupKey: 'models' }, 'viewer')).status, 403);
  assert.equal((await request('config-groups', 'POST', { label: ' ' })).status, 400);
  const created = await request('config-groups', 'POST', { label: ' Custom ' });
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { key: 'custom', label: 'Custom' });
  const duplicateCreate = await request('config-groups', 'POST', { label: ' Models ' });
  assert.equal(duplicateCreate.status, 409);
  assert.deepEqual(await duplicateCreate.json(), { error: 'A configuration group with this name already exists.' });
  assert.equal((await request('config-groups/custom', 'PATCH', { label: 'Models' })).status, 409);
  assert.equal((await request('config-groups/custom', 'PATCH', { label: 'Renamed' })).status, 204);
  assert.deepEqual(await (await request('config-groups')).json(), [{ key: 'models', label: 'Models' }, { key: 'custom', label: 'Renamed' }]);
  const order = 'config-groups/custom/order';
  assert.equal((await request(order, 'PATCH', { direction: 'up' }, 'viewer')).status, 403);
  assert.equal((await request(order, 'PATCH', { direction: 'left' })).status, 400);
  assert.equal((await request('config-groups/missing/order', 'PATCH', { direction: 'down' })).status, 404);
  assert.deepEqual(await (await request(order, 'PATCH', { direction: 'up' })).json(),
    [{ key: 'custom', label: 'Renamed' }, { key: 'models', label: 'Models' }]);
  assert.equal((await request(assignment, 'PUT', { groupKey: 'custom' })).status, 204);
  assert.equal((await request(assignment, 'PUT', { groupKey: null })).status, 204);
  assert.equal((await request(assignment, 'PUT', {})).status, 400);
  assert.equal((await request('config-groups/custom', 'DELETE')).status, 204);
  assert.equal((await request(assignment, 'PUT', { groupKey: 'custom' })).status, 404);
  assert.deepEqual(assignments, [['AGENT_OPENAI_MODEL', 'custom'], ['AGENT_OPENAI_MODEL', null]]);
});

test('imports renamed settings from old and new environment files', () =>
{
  const env = {
    SMITH_AGENT_NAME: 'Test agent',
    BRAVE_SEARCH_API_KEY: 'legacy-test-key',
    SKILL_BRAVE_SEARCH_KEY: 'current-test-key',
    KROKI_SERVER_URL: 'https://kroki.example.invalid',
    SUPADATA_API_KEY: 'youtube-test-key',
  };
  const read = options => Object.fromEntries(AgentConfig.importSettings(env, options)
    .filter(({ value }) => value !== undefined).map(({ key, value }) => [key, value]));
  assert.deepEqual(read(), {
    AGENT_NAME: 'Test agent',
    SKILL_BRAVE_SEARCH_KEY: 'current-test-key',
    SKILL_KROKI_URL: 'https://kroki.example.invalid',
    SKILL_YOUTUBE_KEY: 'youtube-test-key',
  });
  assert.equal(read({ legacyKeys: true }).BRAVE_SEARCH_API_KEY, 'current-test-key');
  assert.equal(read({ legacyKeys: true }).SMITH_AGENT_NAME, 'Test agent');
  assert.equal(AgentConfig.getType('AGENT_NAME'), 'string');
});

test('configuration keeps global values alongside overrides on an older admin server', async (t) =>
{
  const data = new Data();
  const agent = { uuid: 'agent' };
  const requests = [];
  const override = { key: 'AGENT_OPENAI_STREAM', source: 'agent', value: true };
  t.mock.method(data, 'request', async path =>
  {
    requests.push(path);
    return path === 'config' ? [{ ...override, source: 'global', value: false }] : [override];
  });

  assert.deepEqual(await data.listConfig(agent), [{ ...override, hasGlobalValue: true, globalValue: false }]);
  assert.deepEqual(requests, ['agents/agent/config', 'config']);
});

test('shared connections keep configuration local and delegate avatar storage to the agent API', async t =>
{
  const identity = { uuid: 'bcaea454-eee8-49b0-bff6-b6979a439bb0', uid: 'remote', name: 'Remote agent' };
  const local = { uuid: '6372dcc6-f5d1-496a-a555-8857e8f6252d', uid: 'local', name: 'Local agent', known: true };
  const token = 'c'.repeat(64);
  const session = 'd'.repeat(64);
  const login = 'console';
  let connection;
  let avatar;
  let canWrite = true;
  let order;
  t.mock.method(AgentAgent.prototype, 'findIdentity', async () => identity);
  t.mock.method(AgentImage.prototype, 'find', async (uuid, type) =>
  {
    assert.equal(type, 'avatar');
    assert.equal(uuid, identity.uuid);
    return avatar;
  });
  t.mock.method(AgentImage.prototype, 'replace', async (uuid, type, contentType, content) =>
  {
    assert.equal(uuid, identity.uuid);
    assert.equal(type, 'avatar');
    avatar = { content_type: contentType, content };
  });
  t.mock.method(AgentImage.prototype, 'remove', async (uuid, type) =>
  {
    assert.equal(uuid, identity.uuid);
    assert.equal(type, 'avatar');
    avatar = undefined;
  });
  t.mock.method(DbQueryAdminAgentConfig.prototype, 'list', async () => [
    { key: 'AGENT_OPENAI_KEY', value: 'masked-test-secret', source: 'agent', globalValue: 'masked-global-test-secret',
      group: { key: 'models', label: 'Agent : Model' } },
  ]);
  t.mock.method(AdminAgentConnection.prototype, 'saveConnection', async (agent, endpoint, username, access_token) =>
  {
    assert.equal(agent.uuid, identity.uuid);
    connection = { endpoint, login: username, access_token };
  });
  t.mock.method(AdminAgentConnection.prototype, 'find', async uuid => uuid === identity.uuid ? connection : undefined);
  t.mock.method(AdminAgentConnection.prototype, 'list', async () => connection ? [
    { ...connection, agent_uuid: identity.uuid },
    { ...connection, agent_uuid: local.uuid },
  ] : []);
  t.mock.method(DbQueryAdminAgentOrder.prototype, 'updateOrder', async (uuids, previousUuids) =>
  {
    assert.deepEqual(previousUuids, [local.uuid, identity.uuid]);
    order = uuids;
    return true;
  });
  t.mock.method(DbQueryAdminAgents.prototype, 'catalog', async () =>
  ({ agents: connection ? [local, { ...identity, known: false, connected: true }] : [local] }));
  t.mock.method(DbQueryAdminAgents.prototype, 'list', async uuid => uuid === local.uuid ? [local] : []);
  t.mock.method(AdminSession.prototype, 'findUser', async value => value === session ? { is_admin: true } : null);

  const remote = new AgentHttpServer({ name: identity.name, agentUid: identity.uid }, {
    host: '127.0.0.1', port: 0,
    accounts: { authenticate: async (uid, username, hash) =>
    {
      assert.equal(uid, identity.uid);
      if (username !== login || hash !== AgentAccount.hashToken(token)) return null;
      return { permissions: canWrite ? ['agent-admin:read', 'agent-admin:write'] : ['agent-admin:read'] };
    } },
  });
  const agentPrefix = '/agent-labo';
  remote.application.use((request, response, next) =>
  {
    if (!request.url.startsWith(`${agentPrefix}/`)) return response.sendStatus(404);
    request.url = request.url.slice(agentPrefix.length);
    next();
  });
  const profilePrompt = '<agent_profile>\n  Keep replies concise.\n</agent_profile>';
  const skillSummaries = [
    { name: 'SearchSkill', description: 'Searches the web.', loadOnDemand: true },
    { name: 'WebChatSkill', description: 'Sends messages through WebChat.', loadOnDemand: false },
  ];
  const skills = new Map(skillSummaries.map(skill => [skill.name, { ...skill, instructions: 'Not part of the skill summary.' }]));
  const remoteAgent = { name: identity.name, agentUid: identity.uid, profilePrompt, skills };
  remote.registerService(new AgentAdminServerComponent(remoteAgent));
  await remote.start();
  t.after(() => remote.stop());

  const admin = new AdminServer({ basePath: '/admin/' });
  await admin.start('127.0.0.1', 0);
  t.after(() => admin.stop());
  const base = `http://127.0.0.1:${admin.httpServer.address().port}/admin/api/`;
  const endpoint = `http://127.0.0.1:${remote.httpServer.address().port}${agentPrefix}/`;
  const headers = { 'content-type': 'application/json', 'x-smith-admin': '1', cookie: `smith_admin_session=${session}` };
  const send = (path, method, value) => fetch(base + path, { method, headers, body: JSON.stringify(value) });
  const read = path => fetch(base + path, { headers });
  const localPath = `agents/${local.uuid}`;
  assert.equal((await read(`${localPath}/config`)).status, 200);
  assert.equal((await read(`${localPath}/information`)).status, 409);
  assert.equal((await read(`${localPath}/avatar`)).status, 409);
  assert.equal((await read(`${localPath}/list-avatar`)).status, 404);
  assert.equal((await fetch(base + 'agents/status')).status, 401);
  assert.deepEqual(await (await read('agents/status')).json(), []);
  const connect = await send('agents/connect', 'POST', { endpoint, login, token });
  assert.equal(connect.status, 200);
  const registered = await connect.json();
  assert.equal(registered.uuid, identity.uuid);
  assert(!JSON.stringify(registered).includes(token));
  assert.deepEqual(await (await read('agents/status')).json(), [identity.uuid]);
  assert.equal((await send(`agents/${identity.uuid}/order`, 'PATCH', { direction: 'up' })).status, 200);
  assert.deepEqual(order, [identity.uuid, local.uuid]);

  const agentPath = `agents/${identity.uuid}`;
  assert.equal((await read(`${agentPath}/config`)).status, 404);
  assert.equal((await send(`${agentPath}/config/AGENT_OPENAI_KEY`, 'PUT', { value: 'denied' })).status, 404);
  assert.equal((await read(`${agentPath}/avatar`)).status, 404);
  const source = { width: 96, height: 48, channels: 3, background: 'red' };
  const first = await sharp({ create: source }).png().toBuffer();
  assert.equal((await send(`${agentPath}/avatar`, 'PUT', { type: 'image/png', content: first.toString('base64') })).status, 204);
  const previous = avatar.content;
  const next = await sharp({ create: { ...source, background: 'blue' } }).webp().toBuffer();
  const content = next.toString('base64');
  assert.equal((await send(`${agentPath}/avatar`, 'PUT', { type: 'image/webp', content })).status, 204);
  assert.notDeepEqual(avatar.content, previous);
  assert.equal(avatar.content_type, 'image/png');
  const { format, width, height } = await sharp(avatar.content).metadata();
  assert.deepEqual({ format, width, height }, { format: 'png', width: 512, height: 512 });
  const response = await read(`${agentPath}/avatar`);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), avatar.content);
  assert.equal((await send(`${agentPath}/avatar`, 'PUT', { type: 'image/png', content: 'iVBORw0KGgo=' })).status, 400);
  const information = await (await read(`${agentPath}/information`)).json();
  assert.equal(information.hasAvatar, true);
  assert.equal(information.canEditAvatar, true);
  assert.equal(information.profilePrompt, profilePrompt);
  assert.deepEqual(information.skills, skillSummaries);
  assert.equal((await fetch(base + `${agentPath}/information`)).status, 401);
  remoteAgent.profilePrompt = undefined;
  skills.clear();
  const updatedInformation = await (await read(`${agentPath}/information`)).json();
  assert.equal(updatedInformation.profilePrompt, null);
  assert.deepEqual(updatedInformation.skills, []);
  canWrite = false;
  assert.equal((await send(`${agentPath}/avatar`, 'PUT', { type: 'image/webp', content })).status, 403);
  assert.equal((await send(`${agentPath}/avatar`, 'DELETE')).status, 403);
  assert.equal((await read(`${agentPath}/avatar`)).status, 200);
  canWrite = true;
  assert.equal((await send(`${agentPath}/avatar`, 'DELETE')).status, 204);
  assert.equal((await read(`${agentPath}/avatar`)).status, 404);
  assert.equal((await (await read(`${agentPath}/information`)).json()).hasAvatar, false);
  connection.access_token = 'e'.repeat(64);
  assert.deepEqual(await (await read('agents/status')).json(), []);
});

test('a shared database connection provisions its API account once and checks the agent identity', async t =>
{
  const identity = { uuid: 'bcaea454-eee8-49b0-bff6-b6979a439bb0', uid: 'shared', name: 'Shared agent' };
  const session = 'd'.repeat(64);
  const previous = process.env.AGENT_ADMIN_CONNECTION_SECRET;
  process.env.AGENT_ADMIN_CONNECTION_SECRET = 'a'.repeat(64);
  t.after(() =>
  {
    if (previous === undefined) delete process.env.AGENT_ADMIN_CONNECTION_SECRET;
    else process.env.AGENT_ADMIN_CONNECTION_SECRET = previous;
  });
  let tokenHash;
  let endpoint;
  let revoked = false;
  let disabledInDatabase = false;
  let actualIdentity = identity;
  const create = t.mock.method(AgentAccount.prototype, 'addConsoleAccount', async (uuid, login, hash) =>
  {
    assert.equal(uuid, identity.uuid);
    assert.equal(login, 'smith-admin-console');
    tokenHash ??= hash;
  });
  t.mock.method(DbQueryAdminLocalAgents.prototype, 'list', async (login, uuid) =>
  {
    assert.equal(login, 'smith-admin-console');
    if (uuid && uuid !== identity.uuid) return [];
    return [{ agent_uuid: identity.uuid, endpoint, token_hash: revoked ? null : tokenHash,
      has_admin_override: disabledInDatabase, admin_enabled: false }];
  });
  t.mock.method(DbQueryAdminAgents.prototype, 'catalog', async () => ({ agents: [{ ...identity, known: true }] }));
  t.mock.method(AdminAgentConnection.prototype, 'list', async () => []);
  const saveManual = t.mock.method(AdminAgentConnection.prototype, 'saveConnection', async () => {});
  t.mock.method(AdminSession.prototype, 'findUser', async value => value === session ? { is_admin: true } : null);
  t.mock.method(AgentAgent.prototype, 'findIdentity', async () => actualIdentity);
  t.mock.method(AgentImage.prototype, 'find', async () => null);

  const remote = new AgentHttpServer({ name: identity.name, agentUid: identity.uid }, {
    host: '127.0.0.1', port: 0,
    accounts: { authenticate: async (_, login, hash) => login === 'smith-admin-console' && hash === tokenHash && !revoked
      ? { permissions: ['agent-admin:read', 'agent-admin:write'] } : null },
  });
  remote.registerService(new AgentAdminServerComponent({ name: identity.name, agentUid: identity.uid, skills: new Map() }));
  await remote.start();
  t.after(() => remote.stop());

  const admin = new AdminServer();
  await admin.start('127.0.0.1', 0);
  t.after(() => admin.stop());
  const base = `http://127.0.0.1:${admin.httpServer.address().port}/api/agents`;
  const headers = { 'content-type': 'application/json', 'x-smith-admin': '1', cookie: `smith_admin_session=${session}` };
  const connect = (agentUuid, requestHeaders = headers) => fetch(`${base}/connect`, {
    method: 'POST', headers: requestHeaders, body: JSON.stringify({ agentUuid }),
  });
  assert.equal((await connect(identity.uuid, { 'content-type': 'application/json', 'x-smith-admin': '1' })).status, 401);
  assert.equal((await connect(identity.uuid)).status, 400);
  assert.equal(create.mock.callCount(), 0);

  endpoint = `http://127.0.0.1:${remote.httpServer.address().port}`;
  disabledInDatabase = true;
  const disabled = await connect(identity.uuid);
  assert.equal(disabled.status, 409);
  assert.match((await disabled.json()).error, /disabled in this agent’s database configuration/);
  assert.equal(create.mock.callCount(), 0);
  disabledInDatabase = false;
  const connected = await connect(identity.uuid);
  assert.equal(connected.status, 200);
  assert.deepEqual(await connected.json(), { uuid: identity.uuid, agents: [{ ...identity, known: true }] });
  assert.equal((await connect(identity.uuid)).status, 200);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(saveManual.mock.callCount(), 0);
  assert.deepEqual(await (await fetch(`${base}/status`, { headers })).json(), [identity.uuid]);
  assert.equal((await fetch(`${base}/${identity.uuid}/information`, { headers })).status, 200);
  actualIdentity = { ...identity, uuid: '6372dcc6-f5d1-496a-a555-8857e8f6252d' };
  assert.equal((await connect(identity.uuid)).status, 409);
  revoked = true;
  assert.equal((await connect(identity.uuid)).status, 409);
  assert.deepEqual(await (await fetch(`${base}/status`, { headers })).json(), []);
});

test('agent images use the registered database name when the physical name differs', async t =>
{
  const previous = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = 'demo_assistants';
  DbManager.addDatabase({ name: 'agent_smith', database: 'demo_assistants' });
  t.after(async () =>
  {
    if (previous === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previous;
    await DbManager.removeDatabase('agent_smith');
  });
  const image = { content_type: 'image/png', content: Buffer.from('avatar') };
  const query = t.mock.method(DbConnector.prototype, 'query', async function ()
  {
    assert.equal(this.databaseName, 'agent_smith');
    this._rowBuffer = [image];
    this._rowBufferIndex = -1;
  });

  assert.deepEqual(await new AgentImage().find('bcaea454-eee8-49b0-bff6-b6979a439bb0', 'avatar'), image);
  assert.equal(query.mock.callCount(), 1);
});

test('PostgreSQL stores typed agent images and timestamps all application tables', async t =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;
  const client = await database.connect();
  try
  {
    const { rows: missing } = await client.query(`SELECT relation.relname
      FROM pg_class relation
      JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'public' AND relation.relkind = 'r'
        AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = 'pg_class'::regclass AND objid = relation.oid AND deptype = 'e')
        AND ((SELECT count(*) FROM pg_attribute WHERE attrelid = relation.oid AND NOT attisdropped
          AND attname IN ('created_at', 'updated_at') AND attnotnull AND atthasdef) <> 2
          OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = relation.oid AND NOT attisdropped AND attname = 'inserted_at')
          OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = relation.oid AND NOT attisdropped AND attnotnull
            AND attname IN ('uuid', 'id') AND atttypid = 'uuid'::regtype))`);
    assert.deepEqual(missing, []);

    const { rows: [agent] } = await client.query("INSERT INTO public.agent (uid) VALUES ('images-test') RETURNING uuid");
    const { rows: [original] } = await client.query(`INSERT INTO public.agent_image (agent_uuid, type, content_type, content, updated_at)
      VALUES ($1, 'avatar', 'image/png', $2, '2000-01-01'), ($1, 'banner', 'image/png', $3, '2000-01-01')
      RETURNING uuid, created_at, updated_at`, [agent.uuid, Buffer.from('avatar'), Buffer.from('banner')]);
    const { rows: [updated] } = await client.query(`UPDATE public.agent_image SET content = $2 WHERE agent_uuid = $1 AND type = 'avatar'
      RETURNING uuid, created_at, updated_at`, [agent.uuid, Buffer.from('new avatar')]);
    assert.equal(updated.uuid, original.uuid);
    assert.deepEqual(updated.created_at, original.created_at);
    assert.ok(updated.updated_at > original.updated_at);
    const { rows: [banner] } = await client.query("SELECT content FROM public.agent_image WHERE agent_uuid = $1 AND type = 'banner'", [agent.uuid]);
    assert.deepEqual(banner.content, Buffer.from('banner'));
  }
  finally
  {
    await client.end();
  }
});

test('PostgreSQL persists navigation order for local and remote agents and rejects stale moves', async t =>
{
  let local;
  let remote;
  const database = await PostgresTestDatabase.create(t, {
    async beforeUpdate(database)
    {
      const fixture = await database.connect();
      try
      {
        const migrations = new URL('../database/init/', import.meta.url);
        const names = (await readdir(migrations)).filter(name => /^\d{3}-.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= 43).sort();
        for (const name of names) await fixture.query((await readFile(new URL(name, migrations), 'utf8')).trimStart());

        ({ rows: [local] } = await fixture.query(`INSERT INTO public.agent (uid, name, created_at, inserted_at)
          VALUES ('local', 'Local', '2000-01-01', '2001-01-01') RETURNING uuid, created_at`));
        ({ rows: [remote] } = await fixture.query(`INSERT INTO public.admin_agent_connection
          (agent_uuid, uid, name, endpoint, login, access_token, inserted_at)
          VALUES (gen_random_uuid(), 'remote', 'Remote', 'https://example.test', 'test', 'test', '2002-01-01')
          RETURNING agent_uuid AS uuid, inserted_at AS created_at`));
        await fixture.query(`INSERT INTO public.admin_agent_connection (agent_uuid, uid, name, endpoint, login, access_token)
          VALUES ($1, 'local', 'Local', 'https://example.test', 'test', 'test')`, [local.uuid]);
        await fixture.query('UPDATE public.admin_agent_order SET agent_uuids = $1', [[remote.uuid, local.uuid]]);
      }
      finally
      {
        await fixture.end();
      }
    },
  });
  if (!database) return;
  const previous = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  const client = await database.connect();
  try
  {
    const order = new DbQueryAdminAgentOrder();
    const original = [remote.uuid, local.uuid];
    const moved = [local.uuid, remote.uuid];
    assert.deepEqual((await new DbQueryAdminAgents().catalog()).agents.map(agent => agent.uuid), original);
    assert.equal(await order.updateOrder(moved, original), true);
    assert.equal(await order.updateOrder(moved, original), false);
    assert.deepEqual((await new DbQueryAdminAgents().catalog()).agents.map(agent => agent.uuid), moved);
    const { rows: [positions] } = await client.query(`SELECT
      (SELECT display_order FROM public.agent WHERE uuid = $1) AS local,
      (SELECT display_order FROM public.admin_agent_connection WHERE agent_uuid = $2) AS remote,
      (SELECT display_order FROM public.admin_agent_connection WHERE agent_uuid = $1) AS duplicate,
      (SELECT created_at FROM public.agent WHERE uuid = $1) AS local_created_at,
      (SELECT created_at FROM public.admin_agent_connection WHERE agent_uuid = $2) AS remote_created_at,
      to_regclass('public.admin_agent_order') AS old_table`, moved);
    assert.deepEqual(positions, { local: 1, remote: 2, duplicate: null, local_created_at: local.created_at,
      remote_created_at: remote.created_at, old_table: null });
  }
  finally
  {
    await client.end();
    await DbManager.removeDatabase(database.databaseName);
    if (previous === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previous;
  }
});

test('PostgreSQL configuration groups preserve agent API settings and values after regrouping', async t =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;
  const previous = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  const url = new URL(database.connectionString);
  DbManager.addDatabase({ name: database.databaseName, database: database.databaseName, host: url.hostname,
    port: Number(url.port || 5432), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) });
  const client = await database.connect();
  try
  {
    const { rows: [agent] } = await client.query("INSERT INTO public.agent (uid) VALUES ('config-groups-test') RETURNING uuid");
    const configuredUrl = 'https://agent.example.test';
    await new AgentAgentConfig().set(agent.uuid, 'AGENT_API_PUBLIC_URL', configuredUrl);
    const configQuery = new DbQueryAdminAgentConfig();
    const configGroups = new AdminConfigGroup();
    const initial = await configGroups.list();
    assert.deepEqual(initial.slice(0, 2).map(group => group.key), ['agent', 'models']);
    assert.deepEqual(await configGroups.move('agent', 'up'), initial);
    assert.equal(await configGroups.move('missing', 'down'), null);
    assert.deepEqual((await configGroups.move('models', 'up')).slice(0, 2), [initial[1], initial[0]]);
    const { rows: order } = await client.query('SELECT key, display_order FROM public.config_group ORDER BY display_order LIMIT 2');
    assert.deepEqual(order, [{ key: 'models', display_order: 1 }, { key: 'agent', display_order: 2 }]);
    for (const context of [null, agent.uuid])
    {
      const rows = await configQuery.list(context);
      assert.deepEqual([...new Set(rows.map(row => row.group?.key))].slice(0, 2), ['models', 'agent']);
    }
    assert.deepEqual(await configGroups.move('models', 'down'), initial);
    const customGroup = await configGroups.create('Custom');
    assert.deepEqual((await configGroups.list()).at(-1), customGroup);
    assert.equal(await configGroups.assign('AGENT_ADMIN_API_ENABLED', customGroup.key), true);
    assert.equal(await configGroups.assign('AGENT_API_PUBLIC_URL', customGroup.key), true);
    assert.equal(await configGroups.rename(customGroup.key, 'Renamed'), true);
    const moved = (await configQuery.list(agent.uuid)).find(row => row.key === 'AGENT_ADMIN_API_ENABLED');
    assert.deepEqual([moved.group, moved.isAgentApi], [{ ...customGroup, label: 'Renamed', displayOrder: initial.length + 1 }, true]);
    assert.equal(await configGroups.remove(customGroup.key), true);
    const ungrouped = await configQuery.list(agent.uuid);
    assert.equal(ungrouped.find(row => row.key === 'AGENT_ADMIN_API_ENABLED').group, null);
    const publicUrl = ungrouped.find(row => row.key === 'AGENT_API_PUBLIC_URL');
    assert.deepEqual([publicUrl.group, publicUrl.value], [null, configuredUrl]);
    assert.equal(await configGroups.assign('AGENT_API_PUBLIC_URL', customGroup.key), false);
    assert.ok(!(await configQuery.list(null)).some(row => row.key === 'AGENT_ADMIN_API_ENABLED'));
  }
  finally
  {
    await client.end();
    await DbManager.removeDatabase(database.databaseName);
    if (previous === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previous;
  }
});

test('PostgreSQL configuration reads current values and restores inheritance after removing overrides', async t =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;
  const previous = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  const url = new URL(database.connectionString);
  DbManager.addDatabase({ name: database.databaseName, database: database.databaseName, host: url.hostname,
    port: Number(url.port || 5432), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) });
  const client = await database.connect();
  try
  {
    const { rows: [agent] } = await client.query("INSERT INTO public.agent (uid) VALUES ('admin-test') RETURNING uuid");
    const global = new AgentGlobalConfig();
    const local = new AgentAgentConfig();
    const accounts = new AgentAccount();
    const consoleLogin = 'smith-admin-console';
    const tokenHash = AgentAccount.hashToken('test-console-token');
    await local.set(agent.uuid, 'AGENT_API_PUBLIC_URL', 'https://agent.example.test');
    await accounts.addConsoleAccount(agent.uuid, consoleLogin, tokenHash);
    await accounts.addConsoleAccount(agent.uuid, consoleLogin, AgentAccount.hashToken('other-token'));
    const [consoleConnection] = await new DbQueryAdminLocalAgents().list(consoleLogin, agent.uuid);
    assert.equal(consoleConnection.endpoint, 'https://agent.example.test');
    assert.equal(consoleConnection.token_hash, tokenHash);
    const consoleAccount = await AgentAccount.authenticate('admin-test', consoleLogin, tokenHash);
    assert.deepEqual(consoleAccount.permissions, ['agent-admin:read', 'agent-admin:write']);
    const configQuery = new DbQueryAdminAgentConfig();
    const seeded = await configQuery.list(agent.uuid);
    assert.deepEqual(seeded.slice(0, 5).map(row => [row.key, row.group?.key]), [
      ['AGENT_NAME', 'agent'],
      ['AGENT_TIME_ZONE', 'agent'],
      ['AGENT_BROWSER_EXTENSION_ENABLED', 'agent'],
      ['AGENT_OPENAI_MODEL', 'models'],
      ['AGENT_OPENAI_URL', 'models'],
    ]);
    assert.ok(AgentConfig.keys.filter(key => !AgentConfig.isAgentOnly(key))
      .every(key => seeded.some(row => row.key === key && row.group)));
    assert.ok(seeded.some(row => row.key === 'AGENT_ADMIN_API_ENABLED' && row.group?.key === 'agent-api'));
    assert.ok(!(await configQuery.list(null)).some(row => row.key === 'AGENT_ADMIN_API_ENABLED'));
    assert.ok((await configQuery.list(null)).every(row => !AgentConfig.isAgentOnly(row.key)));
    assert.equal(seeded.find(row => row.key === 'AGENT_OPENAI_MODEL').description, 'Primary model');
    assert.equal(seeded.find(row => row.key === 'AGENT_MEMORY_MAX_RETENTION_MS').description, 'Short-term memory retention (ms)');
    assert.ok(seeded.every(row => row.key !== 'SMITH_AGENT_NAME'));
    assert.ok(seeded.every(row => row.key !== 'SMITH_BROWSER_EXTENSION_ENABLED'));
    assert.equal(seeded.find(row => row.key === 'AGENT_BROWSER_EXTENSION_ENABLED').globalValue, false);
    const groups = Array.from(new Map(seeded.filter(row => row.group).map(row => [row.group.key, row.group.label])).values());
    assert.deepEqual(groups.slice(0, 4), ['Agent : General', 'Agent : Model', 'Agent : Memory', 'Agent : Event and Tool Limits']);
    assert.ok(groups.slice(groups.indexOf('Skill : Matrix')).every(label => label.startsWith('Skill : ')));
    assert.deepEqual(seeded.filter(row => row.group?.label === 'Skill : Chat Completion').map(row => row.key), [
      'SKILL_TEXT_OPENAI_MODEL', 'SKILL_TEXT_OPENAI_URL', 'SKILL_TEXT_OPENAI_KEY',
    ]);
    const chatKey = 'SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI';
    const chatUrl = 'SKILL_OPENAI_CHAT_SERVER_URL_OPENAI';
    const [inheritedUrl] = await new DbQueryAgentConfig().list(agent.uuid, [chatUrl]);
    assert.deepEqual([inheritedUrl.source, inheritedUrl.value], ['global', 'https://api.openai.com/']);
    const [globalChat] = await new DbQueryAgentConfig().list(null, [chatKey]);
    assert.deepEqual([globalChat.is_global, globalChat.has_global_value], [true, false]);
    await global.setValue(chatKey, 'test-global-key');
    await local.set(agent.uuid, chatKey, 'test-key');
    const chat = (await configQuery.list(agent.uuid)).find(row => row.key === chatKey);
    assert.deepEqual([chat.group.label, chat.isGlobal, chat.secret, chat.value], ['Skill : OpenAI Chat', true, true, null]);
    const agentConfig = new AgentConfig(agent.uuid);
    assert.deepEqual(await agentConfig.read([chatKey]), { [chatKey]: 'test-key' });
    await local.reset(agent.uuid, chatKey);
    assert.deepEqual(await agentConfig.read([chatKey]), { [chatKey]: 'test-global-key' });
    await global.describe('CUSTOM_SETTING', 'Custom setting');
    assert.deepEqual((await configQuery.list(null)).slice(-1).map(row => [row.key, row.group]), [
      ['CUSTOM_SETTING', null],
    ]);
    await global.setValue('CUSTOM_SETTING', null);
    const runtimeConfig = new DbQueryAgentConfig();
    const [jsonNull] = await runtimeConfig.list(null, ['CUSTOM_SETTING']);
    assert.equal(jsonNull.has_global_value, true);
    assert.equal(jsonNull.global_value, null);
    await global.setValue('CUSTOM_SETTING', undefined);
    const [unset] = await runtimeConfig.list(null, ['CUSTOM_SETTING']);
    assert.equal(unset.has_global_value, false);
    await global.set('AGENT_OPENAI_STREAM', 'Streaming', true);
    assert.equal(await global.setValue('AGENT_OPENAI_STREAM', false), true);
    const [updated] = await new DbQueryAgentConfig().list(null, ['AGENT_OPENAI_STREAM']);
    assert.deepEqual([updated.description, updated.global_value], ['Streaming', false]);
    await global.setValue('AGENT_OPENAI_STREAM', true);
    AgentConfig.initialize(agent.uuid);
    assert.equal(await AgentConfig.AGENT_OPENAI_STREAM, true);
    await local.set(agent.uuid, 'AGENT_OPENAI_STREAM', false);
    assert.equal(await AgentConfig.AGENT_OPENAI_STREAM, false);
    await local.reset(agent.uuid, 'AGENT_OPENAI_STREAM');
    assert.equal(await AgentConfig.AGENT_OPENAI_STREAM, true);
    await global.set('AGENT_OPENAI_STREAM', 'Streaming', undefined);
    assert.equal(await AgentConfig.AGENT_OPENAI_STREAM, undefined);
    await local.set(agent.uuid, 'LOCAL_ONLY', false, { description: 'Agent-specific setting' });
    const [standalone] = await new DbQueryAgentConfig().list(agent.uuid, ['LOCAL_ONLY']);
    assert.deepEqual([standalone.description, standalone.value, standalone.source, standalone.is_global],
      ['Agent-specific setting', false, 'agent', false]);
    assert.deepEqual(await new DbQueryAgentConfig().list(null, ['LOCAL_ONLY']), []);
    assert.equal(await AgentConfig.get('LOCAL_ONLY'), false);
    await global.set('AGENT_OPENAI_STREAM', 'Streaming', true);
    await local.set(agent.uuid, 'AGENT_OPENAI_STREAM', false);
    await global.remove('AGENT_OPENAI_STREAM');
    assert.deepEqual(await new DbQueryAgentConfig().list(null, ['AGENT_OPENAI_STREAM']), []);
    const kept = (await configQuery.list(agent.uuid)).find(row => row.key === 'AGENT_OPENAI_STREAM');
    assert.deepEqual([kept.value, kept.isGlobal, kept.group.key], [false, false, 'models']);
    await local.reset(agent.uuid, 'AGENT_OPENAI_STREAM');
    assert.equal(await AgentConfig.AGENT_OPENAI_STREAM, undefined);
    const account = await new AdminUser().create('operator', 'test-password-123', false);
    const authenticated = await new AdminUser().authenticate(account.login, 'test-password-123');
    const session = new AdminSession();
    const token = await session.create(authenticated.uuid);
    const otherToken = await session.create(authenticated.uuid);
    assert.equal((await session.findUser(token)).uuid, account.uuid);
    const updatedProfile = await new AdminUser().updateProfile(account.uuid, {
      displayName: 'Test Operator', currentPassword: 'test-password-123', password: 'new-password-123',
    }, AdminSession.hashToken(token));
    assert.equal(updatedProfile.displayName, 'Test Operator');
    assert.equal((await session.findUser(token)).displayName, 'Test Operator');
    assert.equal(await session.findUser(otherToken), null);
    assert.equal(await new AdminUser().authenticate(account.login, 'test-password-123'), null);
    await session.revoke(token);
    assert.equal(await session.findUser(token), null);
  }
  finally
  {
    await client.end();
    await DbManager.removeDatabase(database.databaseName);
    if (previous === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previous;
  }
});

test('PostgreSQL Email whitelist is global and inherited when no override exists', async t =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;
  const previous = process.env.AGENT_PG_DB;
  const url = new URL(database.connectionString);
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, database: database.databaseName, host: url.hostname,
    port: Number(url.port || 5432), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) });
  const client = await database.connect();
  try
  {
    const { rows: [agent] } = await client.query("INSERT INTO public.agent (uid) VALUES ('email-test') RETURNING uuid");
    const key = 'SKILL_EMAIL_WHITELIST';
    const setting = (await new DbQueryAdminAgentConfig().list(null)).find(row => row.key === key);
    assert.equal(setting?.group.label, 'Skill : Email');
    const config = new AgentConfig(agent.uuid);
    assert.deepEqual(await config.read([key]), {});

    const global = new AgentGlobalConfig();
    const local = new AgentAgentConfig();
    const contacts = [{ fullname: 'Alice', email: 'alice@example.test' }];
    await global.setValue(key, contacts);
    assert.deepEqual(await config.read([key]), { [key]: contacts });
    await local.set(agent.uuid, key, []);
    assert.deepEqual(await config.read([key]), { [key]: [] });
    await local.reset(agent.uuid, key);
    assert.deepEqual(await config.read([key]), { [key]: contacts });
    await global.setValue(key, undefined);
    assert.deepEqual(await config.read([key]), {});
  }
  finally
  {
    await client.end();
    await DbManager.removeDatabase(database.databaseName);
    if (previous === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previous;
  }
});
