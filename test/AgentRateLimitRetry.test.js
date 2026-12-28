import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';

const rateLimitError = () => new Error(
  'OpenAI chat completion request failed (https://api.example.test/v1/chat/completions): '
  + '429 Too Many Requests - Rate limit exceeded. Limit type: requests.'
);

test('Agent retries rate limits three times with 5, 10 and 20 second delays', async (t) =>
{
  const agent = new Agent();
  const waits = t.mock.method(agent, 'waitForModelRetry', async () => {});
  t.mock.method(console, 'warn', () => {});
  const controller = new AbortController();
  let attempts = 0;
  const generate = t.mock.fn(async () =>
  {
    attempts++;
    if (attempts <= 3) throw rateLimitError();
    return { assistant_text: 'done' };
  });

  const expectedOptions = { input: [{ role: 'user', content: 'request' }] };

  const result = await agent.generateModelResponse(
    { generate },
    expectedOptions,
    { signal: controller.signal }
  );

  assert.equal(result.assistant_text, 'done');
  assert.equal(generate.mock.callCount(), 4);
  assert.deepEqual(waits.mock.calls.map(({ arguments: [delay] }) => delay), [5000, 10000, 20000]);
  for (const { arguments: [options] } of generate.mock.calls)
  {
    assert.deepEqual(options, expectedOptions);
  }
});

test('Agent returns the last rate limit error after the third retry', async (t) =>
{
  const agent = new Agent();
  const waits = t.mock.method(agent, 'waitForModelRetry', async () => {});
  t.mock.method(console, 'warn', () => {});
  const generate = t.mock.fn(async () => { throw rateLimitError(); });

  await assert.rejects(
    agent.generateModelResponse({ generate }, {}),
    /429 Too Many Requests/
  );
  assert.equal(generate.mock.callCount(), 4);
  assert.deepEqual(waits.mock.calls.map(({ arguments: [delay] }) => delay), [5000, 10000, 20000]);
});

test('Agent does not retry other model errors', async (t) =>
{
  const agent = new Agent();
  const waits = t.mock.method(agent, 'waitForModelRetry', async () => {});
  const error = new Error('500 Internal Server Error');
  const generate = t.mock.fn(async () => { throw error; });

  await assert.rejects(agent.generateModelResponse({ generate }, {}), (received) => received === error);
  assert.equal(generate.mock.callCount(), 1);
  assert.equal(waits.mock.callCount(), 0);
  assert.equal(agent.isRateLimitError(Object.assign(new Error('limited'), { status: 429 })), true);
  assert.equal(agent.isRateLimitError(new Error('500 Internal Server Error')), false);
});

test('Agent cancellation interrupts a pending rate limit delay', async () =>
{
  const agent = new Agent();
  const controller = new AbortController();
  const reason = new Error('Task cancelled');
  const waiting = agent.waitForModelRetry(60000, controller.signal);
  controller.abort(reason);

  await assert.rejects(waiting, (error) => error === reason);
});

test('Agent runTask uses rate limit retries without consuming another turn', async (t) =>
{
  const agent = new Agent();
  const agentInput = { source: 'test', startSubTask: async () => {}, endSubTask: async () => {} };
  const userPrompt = [{ role: 'user', content: 'request' }];
  t.mock.method(agent, 'getContext', async () => ({
    systemPrompt: 'system', userPrompt, streamEventsPrompt: userPrompt, loadedSkillNames: new Set(),
  }));
  t.mock.method(agent, 'buildModelTools', () => []);
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'warn', () => {});
  const controller = new AbortController();
  let attempts = 0;
  const generate = t.mock.fn(async () =>
  {
    attempts++;
    if (attempts === 1) throw rateLimitError();
    return {
      choices: [{ message: { tool_calls: [{ id: 'done', function: { name: 'yield_until_next_event', arguments: '{}' } }] } }],
    };
  });
  const client = { averageCharsPerToken: 4, getContextTokenSize: () => 1, generate };
  t.mock.method(agent, 'getModelClient', () => client);
  const waits = t.mock.method(agent, 'waitForModelRetry', async () => {});
  const getContext = agent.getContext;
  t.mock.method(agent, 'executeToolCalls', async () => [{ result: { controlAction: 'yield' } }]);

  await agent.runTask({ agentInput, streamId: 'room', signal: controller.signal });

  assert.equal(generate.mock.callCount(), 2);
  assert.equal(getContext.mock.callCount(), 1);
  assert.deepEqual(waits.mock.calls.map(({ arguments: [delay] }) => delay), [5000]);
});
