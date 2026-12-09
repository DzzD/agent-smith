import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { MatrixClient as MatrixSdkClient } from 'matrix-bot-sdk';
import { MatrixInput } from '../src/inputs/MatrixInput.js';
import { MatrixClient } from '../src/net/client/MatrixClient.js';
import { MatrixSkill } from '../src/skills/ext/MatrixSkill.js';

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
    ['input_message', { origin: { source: 'webchat', streamId: roomId } }, roomId, 'assistant', 'Bonjour'],
    ['input_message', { origin: { source: 'matrix', streamId: '!origin:example.test' } }, roomId, 'assistant', 'Bonjour'],
  ]);
  assert.equal(wakes.length, 2);
  assert.equal(remembered.length, 1);
  assert.equal(remembered[0].type, 'output_message');
  assert.equal(remembered[0].data, 'Bonjour');
  assert.deepEqual(remembered[0].metadata, { origin: { source: 'matrix', streamId: roomId }, memoryOnly: true });
  input.pushEvent = async () => null;
  await input.onMessage({ sender, roomId, content: sent[0].payload, eventId: '$not-persisted' });
  assert.equal(wakes.length, 2);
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
