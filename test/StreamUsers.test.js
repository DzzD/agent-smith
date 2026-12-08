import assert from 'node:assert/strict';
import test from 'node:test';
import { MatrixInput } from '../src/inputs/MatrixInput.js';
import { WebChatInput } from '../src/inputs/WebChatInput.js';
import { WhatsAppInput } from '../src/inputs/WhatsAppInput.js';
import { BrowserExtensionSkill } from '../src/skills/ext/BrowserExtensionSkill.js';
import { MatrixSkill } from '../src/skills/ext/MatrixSkill.js';
import { WebChatSkill } from '../src/skills/ext/WebChatSkill.js';
import { WhatsAppSkill } from '../src/skills/ext/WhatsAppSkill.js';
import { WebChatClient } from '../src/net/client/WebChatClient.js';
import { MatrixClient } from '../src/net/client/MatrixClient.js';

const users = [{ userId: 'member-id', name: 'Member without messages' }];

test('stream inputs return participants without the current agent and preserve duplicate names', async () =>
{
  const peers = [{ userId: 'first', name: 'Camille' }, { userId: 'second', name: 'Camille' }];
  const members = [{ userId: 'agent', name: 'Smith' }, ...peers];
  const list = async (streamId) =>
  {
    assert.equal(streamId, 'room');
    return members;
  };
  const matrix = new MatrixInput({ matrixClient: { listRoomUsers: list, getUserId: async () => 'agent' } });
  const webchat = new WebChatInput({ webChatClient: { listStreamUsers: list, userId: 'agent' } });

  assert.deepEqual(await matrix.getStreamUsers('room'), peers);
  assert.deepEqual(await webchat.getStreamUsers('room'), peers);
  assert.deepEqual(await new WhatsAppInput({}).getStreamUsers('direct'), [{ userId: 'direct' }]);
});

test('Matrix and browser extension delegate member listing to the transport for the requested stream', async () =>
{
  const list = async (streamId) =>
  {
    assert.equal(streamId, 'requested-stream');
    return users;
  };
  const matrix = new MatrixSkill({ matrixClient: { listRoomUsers: list } });
  const browserExtension = new BrowserExtensionSkill({ browserExtensionInput: { getStreamUsers: list } });
  const args = { streamId: 'requested-stream' };

  assert.deepEqual(await matrix.execute('matrix_list_stream_users', args), { users });
  assert.deepEqual(await browserExtension.execute('browser_extension_list_stream_users', args), { users });
});

test('WebChat lists structured members using the authenticated users command', async (t) =>
{
  const client = new WebChatClient({ apiBaseUrl: 'https://example.invalid/api' });
  client.authToken = 'test-token';
  t.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    assert.equal(url, 'https://example.invalid/api/commands');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.deepEqual(JSON.parse(options.body), { input: '/users', streamId: 'requested-stream' });
    return Response.json({ ok: true, users });
  });

  const skill = new WebChatSkill({ webChatClient: client });
  assert.deepEqual(await skill.execute('webchat_list_stream_users', { streamId: 'requested-stream' }), { users });
});

test('Matrix keeps room names and labels unnamed two-member rooms with the other member', async () =>
{
  const ownUserId = '@agent:example.test';
  const peerId = '@camille:example.test';
  const namedRoom = '!named:example.test';
  const directRoom = '!direct:example.test';
  const groupRoom = '!group:example.test';
  const client = new MatrixClient({});
  client.client = {
    getUserId: async () => ownUserId,
    doRequest: async (method, path) =>
    {
      assert.equal(method, 'GET');
      if (path === '/_matrix/client/v3/joined_rooms')
      {
        return { joined_rooms: [namedRoom, directRoom, groupRoom] };
      }

      assert.match(path, /\/members$/);
      const roomId = decodeURIComponent(path.split('/').at(-2));
      assert.ok([directRoom, groupRoom].includes(roomId));
      const ids = roomId === directRoom ? [peerId, ownUserId] : [ownUserId, peerId, '@another:example.test'];
      return { chunk: ids.map((id) => ({ state_key: id, content: { displayname: id === peerId ? 'Camille' : id } })) };
    },
    getRoomStateEvent: async (roomId, eventType) =>
    {
      assert.equal(eventType, 'm.room.name');
      if (roomId === namedRoom) return { name: 'Salon nommé' };
      throw Object.assign(new Error('No name'), { body: { errcode: 'M_NOT_FOUND' } });
    },
  };
  const skill = new MatrixSkill({ matrixClient: client });
  assert.deepEqual(await skill.execute('matrix_list_streams'), {
    streams: [{ streamId: namedRoom, label: 'Salon nommé' }, { streamId: directRoom, label: 'Camille' }, { streamId: groupRoom, label: null }],
  });
});

test('WebChat lists authorized streams with their descriptions as labels', async (t) =>
{
  const client = new WebChatClient({ apiBaseUrl: 'https://example.invalid/api' });
  client.authToken = 'test-token';
  t.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    assert.equal(url, 'https://example.invalid/api/streams');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    return Response.json({ ok: true, streams: [
      { streamId: 'team', description: 'Équipe' },
      { streamId: 'direct', description: null, label: 'Camille' },
      { streamId: 'empty' },
    ] });
  });

  const skill = new WebChatSkill({ webChatClient: client });
  assert.deepEqual(await skill.execute('webchat_list_streams'), {
    streams: [{ streamId: 'team', label: 'Équipe' }, { streamId: 'direct', label: 'Camille' }, { streamId: 'empty', label: null }],
  });
});

test('WhatsApp lists only the current direct correspondent', async () =>
{
  const skill = new WhatsAppSkill({ whatsAppClient: {} });
  const tool = 'whatsapp_list_stream_users';
  const context = { agentInput: { source: 'whatsapp' }, streamId: '33123456789' };

  assert.deepEqual(await skill.execute(tool, {}, context), { users: [{ userId: context.streamId }] });
  await assert.rejects(skill.execute(tool, {}, { ...context, agentInput: { source: 'matrix' } }), /current direct WhatsApp conversation/);
});
