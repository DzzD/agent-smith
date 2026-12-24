import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { ServerResponse } from 'node:http';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentHttpServer } from '../src/app/server/AgentHttpServer.js';
import { ServerComponent } from '../src/app/server/ServerComponent.js';
import { BrowserExtensionInput } from '../src/inputs/BrowserExtensionInput.js';

async function startBrowserExtension(t, { eventManager, onInput, skills = new Map(), extraService })
{
  const streamId = randomUUID();
  const token = 'a'.repeat(64);
  const permissions = ['browser-extension:use'];
  const owner = { uuid: randomUUID(), login: 'owner', fullName: 'browser extension Owner', permissions };
  const guest = { uuid: randomUUID(), login: 'guest', fullName: 'browser extension Guest', permissions };
  const statsOnly = { uuid: randomUUID(), login: 'stats-only', permissions: ['statistics:read'] };
  const users = new Map([[owner.login, owner], [guest.login, guest], [statsOnly.login, statsOnly]]);
  const accounts = {
    authenticate: async (agentUid, login, tokenHash) =>
      agentUid === 'smith' && tokenHash === createHash('sha256').update(token).digest('hex') ? users.get(login) : undefined,
    owns: async (account, id) => account === owner && id === streamId ? { uuid: id } : null,
    deleteChat: async () => true,
    chats: async ({ uuid }) => ({ chats: uuid === owner.uuid ? [{ id: streamId, title: 'Conversation browser extension' }] : [] }),
    listAgentStreams: async (agentUid) => agentUid === 'smith' ? [{ streamId, label: 'Conversation browser extension' }] : [],
    listStreamUsers: async (agentUid, id) => agentUid === 'smith' && id === streamId ? [{ userId: owner.uuid, name: owner.fullName }] : [],
  };
  const input = new BrowserExtensionInput({ accounts });
  const agent = new Agent({ agentUid: 'smith', name: 'Smith', httpPort: 0 });
  agent.createEventManager = () => ({ load: async () => {}, ...eventManager });
  agent.createHttpServer = () => new AgentHttpServer(agent, { host: agent.httpHost, port: agent.httpPort, accounts });
  agent.onInput = onInput;
  for (const [name, skill] of skills) agent.skills.set(name, { load: async () => {}, ...skill });
  agent.registerInput(input).registerHttpService(input.createHttpService());
  if (extraService) agent.registerHttpService(extraService);
  await agent.start();
  t.after(() => agent.stop());
  const { port } = agent.httpServer.httpServer.address();

  async function request(path, { method = 'GET', body, login = owner.login, origin, prefix = '/browser-extension/requests', key = token } = {})
  {
    const response = await fetch(`http://127.0.0.1:${port}${prefix}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(login === null ? {} : { 'X-Smith-Login': login }),
        'Content-Type': 'application/json',
        ...(origin ? { Origin: origin } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
    if (response.headers.get('Content-Type')?.startsWith('text/event-stream')) return response;
    if (!response.headers.get('Content-Type')?.startsWith('application/json'))
    {
      await response.body?.cancel();
      return { status: response.status };
    }
    return { status: response.status, data: await response.json() };
  }

  return { agent, input, streamId, request };
}

test('does not create a listener without any HTTP services', async () =>
{
  const agent = new Agent();
  agent.createEventManager = () => ({ load: async () => {} });
  agent.createHttpServer = () => assert.fail('No HTTP server should be created');
  await agent.start();
  assert.equal(agent.httpServer, null);
});

test('serves separately authorized components on a single listener', async (t) =>
{
  class TestService extends ServerComponent
  {
    path = '/statistics';
    permission = 'statistics:read';
    handle(request, response, account)
    {
      response.json({ login: account.login });
    }
  }

  const { request } = await startBrowserExtension(t, { extraService: new TestService() });
  assert.equal((await request('')).status, 200);
  assert.equal((await request('', { prefix: '/statistics' })).status, 403);
  assert.deepEqual(await request('', { prefix: '/statistics', login: 'stats-only' }), { status: 200, data: { login: 'stats-only' } });
  assert.equal((await request('', { login: 'stats-only' })).status, 403);
});

test('routes shared browser actions without a chat and rejects revoked or foreign browser sessions', async (t) =>
{
  const { input, request } = await startBrowserExtension(t, { onInput: () => assert.fail('Browser actions must not create chat messages') });
  const browserId = randomUUID();
  const post = (operation, fields = {}, login) => request(`/browser-sessions/${browserId}`, { method: 'POST', body: { operation, ...fields }, login });
  assert.deepEqual(input.listBrowserSessions(), []);
  assert.equal((await post('claim', {}, 'stats-only')).status, 403);
  assert.equal((await post('claim')).status, 200);
  assert.deepEqual(input.listBrowserSessions(), [{ browserId, login: 'owner' }]);
  assert.equal((await post('poll', {}, 'guest')).status, 404);

  const pending = input.runBrowserSessionAction(browserId, 'list-tabs', {});
  const { data: { action } } = await post('poll');
  assert.equal(action.type, 'list-tabs');
  assert.equal((await post('result', { actionId: action.id }, 'guest')).status, 404);
  assert.equal((await post('check', { actionId: action.id })).status, 200);
  const result = { tabs: [{ tabId: 4 }] };
  assert.equal((await post('result', { actionId: action.id, result })).status, 200);
  assert.deepEqual(await pending, result);

  const revoked = assert.rejects(input.runBrowserSessionAction(browserId, 'list-tabs', {}), /unavailable/);
  assert.equal((await post('release')).status, 200);
  await revoked;
  assert.deepEqual(input.listBrowserSessions(), []);
  await assert.rejects(input.runBrowserSessionAction(browserId, 'list-tabs', {}), /unavailable/);
});

test('notifies two authenticated views of the same chat after a message is persisted', async (t) =>
{
  const events = [];
  const { agent, streamId, request } = await startBrowserExtension(t, {
    eventManager: { push: async event => ({ ...event, sequence: events.push(event) }) },
    onInput: () => {},
  });
  const path = `/chats/${streamId}/events`;
  assert.equal((await request(path, { login: 'guest' })).status, 404);

  const subscriptions = await Promise.all([request(path), request(path)]);
  const readers = subscriptions.map(response => response.body.getReader());
  const decoder = new TextDecoder();
  try
  {
    for (const reader of readers) assert.match(decoder.decode((await reader.read()).value), /event: changed/);
    const accepted = await request('', { method: 'POST', body: { streamId, message: 'Hello from another browser' } });
    assert.equal(accepted.status, 202);
    for (const reader of readers) assert.match(decoder.decode((await reader.read()).value), /event: changed/);
    assert.equal(events[0].data, 'Hello from another browser');
    await agent.stop();
    for (const reader of readers) assert.equal((await reader.read()).done, true);
  }
  finally
  {
    await Promise.all(readers.map(reader => reader.cancel().catch(() => {})));
  }
});

test('persists and signals a message from Matrix without an active browser extension request', async (t) =>
{
  const events = [];
  const wakes = [];
  const order = [];
  const { input, streamId, request } = await startBrowserExtension(t, {
    eventManager: { push: async event =>
    {
      order.push('persist');
      return { ...event, sequence: events.push(event) };
    } },
    onInput: (wake) =>
    {
      order.push('wake');
      wakes.push({ ...wake, persistedCount: events.length });
    },
  });
  const matrixContext = { streamId: 'matrix-room', agentInput: { source: 'matrix' } };
  assert.deepEqual(await input.listStreams(), [{ streamId, label: 'Conversation browser extension' }]);
  const response = await request(`/chats/${streamId}/events`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try
  {
    await reader.read();
    const write = ServerResponse.prototype.write;
    t.mock.method(ServerResponse.prototype, 'write', function (chunk, ...args)
    {
      if (typeof chunk === 'string' && chunk.startsWith('event: changed')) order.push('notify');
      return write.call(this, chunk, ...args);
    });
    await assert.rejects(input.sendMessage(randomUUID(), 'Wrong chat', null, 'text', [], matrixContext), /unavailable browser extension conversation/);
    await input.sendMessage(streamId, 'Hello from Matrix', null, 'text', [], matrixContext);
    assert.match(decoder.decode((await reader.read()).value), /event: changed/);
    assert.equal(events.length, 1);
    assert.equal(events[0].streamId, streamId);
    assert.equal(events[0].type, 'output_message');
    assert.equal(events[0].data, 'Hello from Matrix');
    assert.equal(events[0].parentMessageId, undefined);
    assert.deepEqual(events[0].metadata, { origin: { source: 'matrix', streamId: 'matrix-room' } });
    assert.deepEqual(wakes, []);
    assert.deepEqual(order, ['persist', 'notify']);
    assert.equal(new Agent().createEventManager().buildEventsPrompt(events)[0].role, 'assistant');
  }
  finally
  {
    await reader.cancel().catch(() => {});
  }
});

test('answers in an owned browser chat without an active request', async (t) =>
{
  const events = [];
  const { input, streamId } = await startBrowserExtension(t, {
    eventManager: { push: async event => ({ ...event, sequence: events.push(event) }) },
    onInput: () => assert.fail('An outgoing message must not wake the agent.'),
  });
  await assert.rejects(input.answer(randomUUID(), 'Wrong chat'), /unavailable browser extension conversation/);
  await input.answer(streamId, 'Trigger response');
  assert.equal(events.length, 1);
  assert.equal(events[0].streamId, streamId);
  assert.equal(events[0].type, 'output_message');
  assert.equal(events[0].data, 'Trigger response');
  assert.equal(events[0].parentMessageId, undefined);
  assert.deepEqual(new Agent().createEventManager().buildEventsPrompt(events), []);
});

test('bridges browser extension messages, attachments, replies and actions through account-scoped HTTP requests', async (t) =>
{
  const events = [];
  const fileId = randomUUID();
  const contents = Buffer.alloc(120 * 1024, 'x');
  const skills = new Map([['TempFileManagerSkill', {
    createFile: async ({ data, description }) =>
    {
      assert.deepEqual(data, contents);
      assert.equal(description, 'notes.txt');
      return { uuid: fileId };
    },
    attachFilesToEvent: async () => {},
  }]]);
  const { input, streamId, request } = await startBrowserExtension(t, {
    skills,
    eventManager: { push: async event => ({ ...event, sequence: events.push(event) }) },
    onInput: ({ agentInput, streamId }) => agentInput.addStream(streamId),
  });

  assert.deepEqual(await request(''), { status: 200, data: { agentName: 'Smith' } });
  assert.equal((await request('', { prefix: '/requests' })).status, 404);
  assert.equal((await request('', { login: 'stats-only' })).status, 403);
  assert.equal((await request('', { login: null })).status, 403);
  assert.equal((await request('', { key: 'b'.repeat(64) })).status, 403);
  assert.equal((await request('', { origin: 'https://example.test' })).status, 403);
  for (const origin of [`moz-extension://${randomUUID()}`, 'moz-extension://3f42c9a0b1d24e6fa98b7c5d4e3f2a1b'])
  {
    assert.deepEqual(await request('', { origin }), { status: 200, data: { agentName: 'Smith' } });
  }
  const accepted = await request('', { method: 'POST', body: {
    streamId, message: ' Bonjour ', attachments: [{ name: 'notes.txt', mimeType: 'text/plain', data: contents.toString('base64') }],
  } });
  assert.equal(accepted.status, 202);
  assert.deepEqual(await input.listStreams(streamId), [{ streamId, label: 'Conversation browser extension' }]);
  await assert.rejects(input.listStreams(randomUUID()), /authenticated browser extension account/);
  const { requestId, activeRequestId, sequence, attachments } = accepted.data;
  assert.equal(activeRequestId, requestId);
  assert.equal(sequence, 1);
  assert.equal(attachments[0].id, fileId);
  assert.deepEqual(events[0].attachments, attachments);
  assert.equal(events[0].data, 'Bonjour');
  assert.equal(events[0].senderId, 'owner');
  assert.equal(events[0].senderName, 'browser extension Owner');
  assert.equal((await request(`/${requestId}`, { login: 'guest' })).status, 404);
  assert.equal((await request(`/chats/${streamId}`, { method: 'DELETE' })).status, 409);

  const controlId = randomUUID();
  const previousControlId = randomUUID();
  const control = (id, operation) => request('/browser-control', { method: 'POST', body: { streamId, controlId: id, operation } });
  assert.equal((await control(previousControlId, 'claim')).status, 200);
  assert.deepEqual(await control(controlId, 'claim'), { status: 200, data: { enabled: true } });
  assert.equal((await control(previousControlId, 'renew')).status, 409);
  assert.equal((await control(previousControlId, 'release')).status, 200);
  assert.equal((await control(controlId, 'renew')).status, 200);
  const action = input.runBrowserAction(streamId, 'get-tab');
  const result = { title: 'Example' };
  const completedAction = Promise.all([
    action,
    (async () =>
    {
      const { data } = await request(`/${requestId}`);
      assert.equal(data.action.type, 'get-tab');
      assert.equal(data.action.controlId, controlId);
      return request(`/${requestId}/actions/${data.action.id}`, { method: 'POST', body: { result } });
    })(),
  ]);
  assert.deepEqual(await completedAction, [result, { status: 200, data: { accepted: true } }]);

  await input.answer(streamId, 'Salut', null, 'text');
  await input.endTask(streamId);
  assert.equal(events[1].parentMessageId, requestId);
  assert.equal(input.hasStream(streamId), false);
  assert.deepEqual(await request(`/${requestId}`), {
    status: 200, data: { done: true, replies: [{ sequence: 2, message: 'Salut', url: null, format: 'text' }] },
  });
  assert.deepEqual(await request(`/chats/${streamId}`, { method: 'DELETE' }), { status: 200, data: { deleted: true } });
  assert.equal((await request(`/${requestId}`)).status, 404);
});

test('keeps the active browser extension request when a second message is publishing as the first task ends', async (t) =>
{
  const publishing = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let sequence = 0;
  const { input, streamId, request } = await startBrowserExtension(t, {
    eventManager: { push: async event =>
    {
      if (event.data === 'second')
      {
        publishing.resolve();
        await resume.promise;
      }
      return { sequence: ++sequence };
    } },
    onInput: ({ agentInput, streamId }) => agentInput.addStream(streamId),
  });

  const first = await request('', { method: 'POST', body: { streamId, message: 'first' } });
  assert.equal(first.status, 202);
  const path = `/${first.data.requestId}`;
  const pending = request('', { method: 'POST', body: { streamId, message: 'second' } });
  try
  {
    await Promise.race([publishing.promise, pending.then(() => assert.fail('Second message did not reach publication'))]);
    await input.endTask(streamId);
    assert.equal(input.hasStream(streamId), true);
    assert.deepEqual(await request(path), { status: 200, data: { done: false, replies: [] } });
  }
  finally
  {
    resume.resolve();
    await pending;
  }

  const second = await pending;
  assert.equal(second.status, 202);
  assert.notEqual(second.data.requestId, first.data.requestId);
  assert.equal(second.data.activeRequestId, first.data.requestId);
  assert.deepEqual(await request(path), { status: 200, data: { done: false, replies: [] } });
  await input.endTask(streamId);
  assert.deepEqual(await request(path), { status: 200, data: { done: true, replies: [] } });
});
