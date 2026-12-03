import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { ChromeInput } from '../src/inputs/ChromeInput.js';

async function startChrome(t, { eventManager, onInput, skills = new Map() })
{
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));

  const streamId = randomUUID();
  const token = 'a'.repeat(64);
  const owner = { uuid: randomUUID(), login: 'owner', fullName: 'Chrome Owner' };
  const guest = { uuid: randomUUID(), login: 'guest', fullName: 'Chrome Guest' };
  const users = new Map([[owner.login, owner], [guest.login, guest]]);
  const input = new ChromeInput({ listenPort: port, accounts: {
    authenticate: async (agentUid, login) => agentUid === 'smith' ? users.get(login) : undefined,
    owns: async (account, id) => account === owner && id === streamId ? { uuid: id } : null,
    deleteChat: async () => true,
  } });
  input.agent = { agentUid: 'smith', name: 'Smith', eventManager, skills, onInput };
  await input.start();
  t.after(() => input.stop());

  async function request(path, { method = 'GET', body, login = owner.login, origin } = {})
  {
    const response = await fetch(`http://127.0.0.1:${port}/requests${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Smith-Login': login,
        'Content-Type': 'application/json',
        ...(origin ? { Origin: origin } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
    return { status: response.status, data: await response.json() };
  }

  return { input, streamId, request };
}

test('bridges Chrome messages, attachments, replies and actions through account-scoped HTTP requests', async (t) =>
{
  const events = [];
  const fileId = randomUUID();
  const contents = Buffer.from('notes');
  const skills = new Map([['TempFileManagerSkill', {
    createFile: async ({ data, description }) =>
    {
      assert.deepEqual(data, contents);
      assert.equal(description, 'notes.txt');
      return { uuid: fileId };
    },
    attachFilesToEvent: async () => {},
  }]]);
  const { input, streamId, request } = await startChrome(t, {
    skills,
    eventManager: { push: async event => ({ ...event, sequence: events.push(event) }) },
    onInput: ({ agentInput, streamId }) => agentInput.addStream(streamId),
  });

  assert.deepEqual(await request(''), { status: 200, data: { agentName: 'Smith' } });
  for (const origin of [`moz-extension://${randomUUID()}`, 'moz-extension://3f42c9a0b1d24e6fa98b7c5d4e3f2a1b'])
  {
    assert.deepEqual(await request('', { origin }), { status: 200, data: { agentName: 'Smith' } });
  }
  const accepted = await request('', { method: 'POST', body: {
    streamId, message: ' Bonjour ', attachments: [{ name: 'notes.txt', mimeType: 'text/plain', data: contents.toString('base64') }],
  } });
  assert.equal(accepted.status, 202);
  const { requestId, activeRequestId, sequence, attachments } = accepted.data;
  assert.equal(activeRequestId, requestId);
  assert.equal(sequence, 1);
  assert.equal(attachments[0].id, fileId);
  assert.deepEqual(events[0].attachments, attachments);
  assert.equal(events[0].data, 'Bonjour');
  assert.equal(events[0].senderId, 'owner');
  assert.equal(events[0].senderName, 'Chrome Owner');
  assert.equal((await request(`/${requestId}`, { login: 'guest' })).status, 404);
  assert.equal((await request(`/chats/${streamId}`, { method: 'DELETE' })).status, 409);

  const controlId = randomUUID();
  assert.deepEqual(await request('/browser-control', { method: 'POST', body: { streamId, controlId } }), {
    status: 200, data: { enabled: true },
  });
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

test('keeps the active Chrome request when a second message is publishing as the first task ends', async (t) =>
{
  const publishing = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let sequence = 0;
  const { input, streamId, request } = await startChrome(t, {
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
