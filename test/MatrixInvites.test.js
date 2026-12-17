import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { MatrixClient as MatrixSdkClient } from 'matrix-bot-sdk';
import { MatrixInput } from '../src/inputs/MatrixInput.js';
import { MatrixClient } from '../src/net/client/MatrixClient.js';
import { MatrixSkill } from '../src/skills/ext/MatrixSkill.js';
import { AgentImage } from '../src/app/db/models/AgentImage.js';

for (const [label, options, shouldJoin] of [
  ['by default', {}, false],
  ['when enabled', { autoAcceptInvites: true }, true],
])
{
  test(`Matrix invitation handling ${label}`, async () =>
  {
    const roomId = '!new-room:example.test';
    const joined = [];
    const sdk = new EventEmitter();
    sdk.setAccountData = async () => {};
    sdk.getAccountData = async () => ({});
    sdk.joinRoom = async (id) => joined.push(id);
    sdk.start = async () =>
    {
      for (const onInvite of sdk.listeners('room.invite')) await onInvite(roomId);
    };

    const matrixClient = new MatrixClient({ matrixServerUrl: 'https://example.test', accessToken: 'test-token' });
    matrixClient.createMatrixClient = () => sdk;
    matrixClient.queryOwnDevice = async () => {};
    new MatrixSkill({ matrixClient, ...options });

    await matrixClient.connect();
    assert.deepEqual(joined, shouldJoin ? [roomId] : []);
  });
}

test('Matrix routes its own messages when they return from the room', async () =>
{
  const roomId = '!destination:example.test';
  const sent = [];
  const client = new MatrixClient({ matrixServerUrl: 'https://example.test', accessToken: 'test-token' });
  client.client = { sendMessage: async (id, payload) => sent.push({ id, payload }) };
  const skill = new MatrixSkill({ matrixClient: client });
  const received = [];
  const remembered = [];
  const wakes = [];
  const sender = '@smith:example.test';
  client.getUserId = async () => sender;
  const input = new MatrixInput({ matrixClient: client });
  input.agent = { name: 'Smith', eventManager: { push: async event => remembered.push(event) }, onInput: event => wakes.push(event) };
  input.pushEvent = async event => received.push(event);
  skill.agent = { getInputBySource: () => input };
  const args = { roomId, message: 'Bonjour' };

  await skill.send_matrix_message(args, { streamId: roomId, agentInput: { source: 'webchat' } });
  await skill.send_matrix_message({ ...args, messageId: '$parent' }, { streamId: '!origin:example.test', agentInput: { source: 'matrix' } });
  await skill.send_matrix_message(args, { streamId: roomId, agentInput: { source: 'matrix' } });

  assert.equal(received.length, 0);
  assert.equal(wakes.length, 0);
  assert.equal(remembered.length, 0);
  const key = 'fr.asp.agent_smith.metadata';
  assert.deepEqual(sent.map(({ payload }) => payload[key]), [
    { origin: { source: 'webchat', streamId: roomId } },
    { origin: { source: 'matrix', streamId: '!origin:example.test' } },
    { origin: { source: 'matrix', streamId: roomId } },
  ]);
  assert.equal(sent[1].payload['m.relates_to']['m.in_reply_to'].event_id, '$parent');
  assert.ok(sent.every(({ payload }) => payload.body === 'Bonjour'));
  for (const [index, { id, payload }] of sent.entries())
  {
    await input.onMessage({ sender, roomId: id, content: payload, eventId: `$echo-${index}` });
  }
  assert.deepEqual(received.map(({ type, metadata, streamId, senderId, data }) => [type, metadata, streamId, senderId, data]), [
    ['output_message', { origin: { source: 'webchat', streamId: roomId } }, roomId, 'assistant', 'Bonjour'],
    ['output_message', { origin: { source: 'matrix', streamId: '!origin:example.test' } }, roomId, 'assistant', 'Bonjour'],
  ]);
  assert.equal(wakes.length, 0);
  assert.equal(remembered.length, 1);
  assert.equal(remembered[0].type, 'output_message');
  assert.equal(remembered[0].data, 'Bonjour');
  assert.deepEqual(remembered[0].metadata, { origin: { source: 'matrix', streamId: roomId }, memoryOnly: true });
  await input.onMessage({ sender: '@other:example.test', roomId, content: sent[0].payload, eventId: '$external' });
  assert.equal(received.at(-1).type, 'input_message');
  assert.deepEqual(wakes, [{ agentInput: input, streamId: roomId }]);
});

test('Matrix reads updated credentials and reconnects only when the connection changes', async t =>
{
  let configuration = { url: 'https://matrix.example.test', accessToken: 'first-token', autoAcceptInvites: false };
  const matrix = new MatrixClient({ settings: { then: resolve => resolve({ ...configuration }) } });
  t.after(() => matrix.stop());
  const connections = [];
  matrix.createMatrixClient = token =>
  {
    const sdk = new EventEmitter();
    sdk.setAccountData = async () => {};
    sdk.getAccountData = async () => ({});
    sdk.start = async () => {};
    sdk.disconnect = async () => { sdk.stopped = true; };
    connections.push({ token, sdk });
    return sdk;
  };
  matrix.queryOwnDevice = async () => {};
  const messages = [];
  matrix.onMessage(message => messages.push(message));
  await matrix.connect();

  configuration.autoAcceptInvites = true;
  await matrix.refreshSettings();
  assert.equal(matrix.autoAcceptInvites, true);
  assert.equal(connections.length, 1);

  configuration.accessToken = 'second-token';
  await Promise.all([matrix.refreshSettings(), matrix.refreshSettings()]);
  assert.deepEqual(connections.map(({ token }) => token), ['first-token', 'second-token']);
  assert.equal(connections[0].sdk.stopped, true);
  const event = { type: 'm.room.message', content: { body: 'test' } };
  connections[0].sdk.emit('room.event', '!old:example.test', event);
  connections[1].sdk.emit('room.event', '!new:example.test', event);
  assert.deepEqual(messages.map(({ roomId }) => roomId), ['!new:example.test']);

  configuration = {};
  await matrix.refreshSettings();
  assert.equal(matrix.client, null);
  assert.equal(connections[1].sdk.stopped, true);
});

test('Matrix synchronizes the stored agent avatar on connection and reconnect', async t =>
{
  let token = 'first-token';
  let avatar = { content: Buffer.from('first image'), content_type: 'image/png' };
  const find = t.mock.method(AgentImage.prototype, 'find', async () => avatar);
  const matrixClient = new MatrixClient({ settings: { then: resolve => resolve({ url: 'https://example.test', accessToken: token }) } });
  const input = new MatrixInput({ matrixClient });
  input.agent = { eventManager: { agentUuid: 'agent-uuid' } };
  t.after(() => input.stop());
  matrixClient.queryOwnDevice = async () => {};
  const updates = [];
  matrixClient.createMatrixClient = credentials =>
  {
    const sdk = new EventEmitter();
    sdk.setAccountData = async () => {};
    sdk.getAccountData = async () => ({});
    sdk.start = async () => {};
    sdk.uploadContent = async (bytes, mimeType) =>
    {
      updates.push([credentials, bytes.toString(), mimeType]);
      return `mxc://example.test/${credentials}`;
    };
    sdk.setAvatarUrl = async url => updates.push([credentials, url]);
    return sdk;
  };

  await input.start();
  await matrixClient.refreshSettings();
  token = 'second-token';
  avatar = { content: Buffer.from('second image'), content_type: 'image/jpeg' };
  await matrixClient.refreshSettings();
  token = 'third-token';
  avatar = undefined;
  await matrixClient.refreshSettings();

  assert.deepEqual(find.mock.calls.map(({ arguments: args }) => args), Array.from({ length: 3 }, () => ['agent-uuid', 'avatar']));
  assert.deepEqual(updates, [
    ['first-token', 'first image', 'image/png'], ['first-token', 'mxc://example.test/first-token'],
    ['second-token', 'second image', 'image/jpeg'], ['second-token', 'mxc://example.test/second-token'],
  ]);
});

for (const hideProfile of [false, true])
{
  test(`Matrix profile privacy at startup (hideProfile=${hideProfile})`, async () =>
  {
    const requests = [];
    const matrixClient = new MatrixClient({ matrixServerUrl: 'https://example.test', accessToken: 'test-token' });
    const sdk = new MatrixSdkClient('https://example.test', 'test-token');
    sdk.getUserId = async () => '@smith:example.test';
    sdk.doRequest = async (...args) => requests.push(args);
    sdk.getAccountData = async () => ({});
    sdk.start = async () => {};
    matrixClient.createMatrixClient = () => sdk;
    matrixClient.queryOwnDevice = async () => {};
    new MatrixSkill({ matrixClient, ...(hideProfile ? { hideProfile: true } : {}) });

    await matrixClient.connect();

    const path = '/_matrix/client/v3/user/%40smith%3Aexample.test/account_data/im.vector.hide_profile';
    const privacyRequests = () => requests.filter(([, url]) => url === path);
    assert.deepEqual(privacyRequests(), hideProfile ? [['PUT', path, null, { hide_profile: true }]] : []);

    await matrixClient.setProfileHidden(false);
    assert.deepEqual(privacyRequests().at(-1), ['PUT', path, null, { hide_profile: false }]);
  });
}
