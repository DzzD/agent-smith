import assert from 'node:assert/strict';
import test from 'node:test';
import { WebChatClient } from '../src/net/client/WebChatClient.js';

test('WebChat synchronizes the configured avatar before SSE and posts read cursors', async testContext =>
{
  const requests = [];
  const image = Buffer.from('test-image');
  testContext.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    const path = new URL(url).pathname;
    requests.push([path, options.headers?.Authorization, options.body ? JSON.parse(options.body) : null]);
    if (path.endsWith('/login')) return Response.json({ token: 'test-token', user: { id: 'agent' } });
    if (path.endsWith('/events')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    return Response.json({ ok: true, user: { id: 'agent' } });
  });
  const client = new WebChatClient({ login: 'agent', password: 'password' });
  testContext.after(() => client.stop());
  await client.start({ getProfileAvatar: async () => ({ content: image }) });
  await client.markMessageRead('stream/a', 'message-id');
  assert.deepEqual(requests.map(([path]) => path), ['/webchat/api/login', '/webchat/api/user', '/webchat/api/events', '/webchat/api/streams/stream%2Fa/read']);
  assert.deepEqual(requests[1].slice(1), ['Bearer test-token', { avatarBase64: image.toString('base64') }]);
  assert.deepEqual(requests[3].slice(1), ['Bearer test-token', { messageId: 'message-id' }]);
});

test('WebChat refreshes credentials on a running connection', async t =>
{
  let config = {};
  const logins = [];
  const streams = [];
  t.mock.method(globalThis, 'fetch', async (url, options) =>
  {
    if (String(url).endsWith('/login'))
    {
      logins.push([String(url), JSON.parse(options.body).password]);
      return Response.json({ token: `token-${logins.length}`, user: { id: 'agent' } });
    }

    streams.push(options.signal);
    return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
  });
  const client = new WebChatClient({ settings: { then: resolve => resolve({ ...config }) } });
  t.after(() => client.stop());
  await client.start();
  assert.equal(logins.length, 0);

  config = { url: 'https://first.example.test', login: 'agent', password: 'first-password' };
  await client.refreshSettings();
  await client.refreshSettings();
  assert.equal(logins.length, 1);
  assert.equal(client.authToken, 'token-1');

  config.maxBodySizeBytes = 234;
  await client.refreshSettings();
  assert.equal(logins.length, 1);
  assert.equal(streams[0].aborted, false);
  assert.equal(client.maxBodySizeBytes, 234);

  config = { url: 'https://second.example.test', login: 'agent', password: 'second-password', maxBodySizeBytes: 123 };
  await client.refreshSettings();
  assert.deepEqual(logins, [
    ['https://first.example.test/login', 'first-password'],
    ['https://second.example.test/login', 'second-password'],
  ]);
  assert.equal(streams[0].aborted, true);
  assert.equal(client.authToken, 'token-2');
  assert.equal(client.maxBodySizeBytes, 123);

  config = {};
  await client.refreshSettings();
  assert.equal(client.authToken, '');
  assert.equal(streams[1].aborted, true);
});

test('renews typing until the assistant explicitly stops the task', async (testContext) =>
{
  const requests = [];
  const originalFetch = globalThis.fetch;

  testContext.after(() =>
  {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (url, options) =>
  {
    requests.push({ url, body: JSON.parse(options.body) });
    return new Response('', { status: 200 });
  };

  const client = new WebChatClient({ login: 'agent', password: 'password' });
  client.authToken = 'test-token';

  await client.sendTypingStart('stream-a', 40);
  await new Promise((resolve) => setTimeout(resolve, 95));
  await client.sendTypingStop('stream-a');
  await client.stop();

  const typingStates = requests.map((request) => request.body.isTyping);
  assert.equal(typingStates.filter(Boolean).length >= 4, true);
  assert.equal(typingStates.at(-1), false);
});

test('stops typing renewals when the initial typing request fails', async (testContext) =>
{
  let requestCount = 0;
  const originalFetch = globalThis.fetch;

  testContext.after(() =>
  {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
  {
    requestCount++;
    return new Response('temporary failure', { status: 503 });
  };

  const client = new WebChatClient({ login: 'agent', password: 'password' });
  client.authToken = 'test-token';

  await assert.rejects(client.sendTypingStart('stream-a', 40), /typing_http_503/);
  await new Promise((resolve) => setTimeout(resolve, 75));
  await client.stop();

  assert.equal(requestCount, 1);
});

test('keeps scheduling typing renewals after a transient ping failure', async (testContext) =>
{
  let requestCount = 0;
  const originalFetch = globalThis.fetch;

  testContext.after(() =>
  {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
  {
    requestCount++;

    if (requestCount === 2)
    {
      return new Response('temporary failure', { status: 503 });
    }

    return new Response('', { status: 200 });
  };

  const client = new WebChatClient({ login: 'agent', password: 'password' });
  client.authToken = 'test-token';

  await client.sendTypingStart('stream-a', 40);
  await new Promise((resolve) => setTimeout(resolve, 75));
  await client.sendTypingStop('stream-a');
  await client.stop();

  assert.equal(requestCount >= 4, true);
});
