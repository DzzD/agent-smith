import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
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
