import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentEventManager } from '../src/AgentEventManager.js';
import { OpenAIChatCompletion } from '../src/net/client/openai/OpenAIChatCompletion.js';

test('keeps WebChat send error messages in the agent prompt', () =>
{
  const eventManager = new AgentEventManager({});
  const messages = eventManager.buildEventsPrompt([
    {
      type: 'tool_call',
      data: [{ call_id: 'send-call', name: 'send_webchat_message', arguments: '{}' }],
    },
    {
      type: 'tool_result',
      data: {
        call_id: 'send-call',
        name: 'send_webchat_message',
        durationMs: 8,
        result: {
          ok: false,
          error: {
            type: 'tool_execution_error',
            message: 'WebChat rejected the message payload.',
          },
        },
      },
    },
  ]);

  assert.equal(messages[1].role, 'tool');
  assert.deepEqual(JSON.parse(messages[1].content), {
    type: 'tool_execution_error',
    message: 'WebChat rejected the message payload.',
    durationMs: 8,
  });
});

test('preserves participant names in chat completions without naming tool results or system messages', () =>
{
  const eventManager = new AgentEventManager({ name: 'Agent Smith', protocolErrorMessageRole: 'system' });
  const toolCall = { call_id: 'resolved', name: 'send_webchat_message', arguments: '{}' };
  const input = eventManager.buildEventsPrompt([
    { type: 'input_message', senderName: 'Alice-42', senderId: 'alice-id', data: 'Hello' },
    { type: 'input_file', senderId: 'bob-id', data: { tempFileName: 'notes.txt' } },
    { type: 'input_reaction', data: { reactionKey: '+1' } },
    { type: 'tool_call', senderId: 'assistant', data: [toolCall, { ...toolCall, call_id: 'unresolved' }] },
    { type: 'tool_result', senderName: 'Agent Smith', data: { call_id: 'resolved', result: 'Sent' } },
    { type: 'protocol_error', senderName: 'Agent Smith', data: { reason: 'assistant_no_tool_call' } },
  ]);
  const { messages } = new OpenAIChatCompletion().buildRequest({ input });
  assert.deepEqual(messages.map(({ role }) => role), ['user', 'user', 'user', 'assistant', 'tool', 'system']);
  assert.equal(messages[0].name, 'Alice-42');
  assert.equal(messages[1].name, 'bob-id');
  assert.equal(messages[3].name, 'Agent_Smith');
  assert.deepEqual(messages[3].tool_calls.map(({ id }) => id), ['resolved']);
  assert.equal(messages[4].tool_call_id, 'resolved');
  for (const index of [2, 4, 5]) assert.equal(Object.hasOwn(messages[index], 'name'), false);

  const systemEvents = new AgentEventManager({ inputMessageRole: 'system' });
  const [systemInput] = systemEvents.buildEventsPrompt([{ type: 'input_message', senderName: 'Alice-42', data: 'Hello' }]);
  assert.equal(systemInput.role, 'system');
  assert.equal(Object.hasOwn(systemInput, 'name'), false);
});

const noToolCallRecovery = [
  'Your previous output was rejected because it contained no tool call.',
  'If the task is complete or a reply has already been delivered and no further action is needed, call yield_until_next_event.',
  'Otherwise, call the appropriate tool to continue the task.',
].join('\n');

test('logs rejected assistant text without reinjecting it into the prompt', async (contextTest) =>
{
  const agent = new Agent();
  const pushEvent = contextTest.mock.fn();
  const warn = contextTest.mock.method(console, 'warn', () => {});
  const rejectedText = 'The report is ready.';
  await agent.onNoToolCallError({ source: 'webchat', pushEvent }, 'room', rejectedText);

  const [event] = pushEvent.mock.calls[0].arguments;
  const legacyEvent = { ...event, data: { ...event.data, error: 'Call send_webchat_message.', message: rejectedText } };
  const messages = agent.createEventManager().buildEventsPrompt([event, legacyEvent]);
  assert.equal(event.streamId, 'room');
  assert.equal(event.data.message, '');
  assert.equal(warn.mock.calls[0].arguments[1], rejectedText);
  const feedback = `<protocol_error reason="assistant_text_without_tool_call">\n${noToolCallRecovery}\n</protocol_error>`;
  assert.deepEqual(messages, [{ role: 'user', content: feedback }, { role: 'user', content: feedback }]);
});

test('uses configurable roles for incoming messages and protocol errors in the stream prompt', async (contextTest) =>
{
  const agent = new Agent();
  agent.eventManager = agent.createEventManager();
  contextTest.mock.method(agent.eventManager, 'getLastEvents', async () => [
    { type: 'input_message', data: 'Hello' },
    { type: 'input_file', data: { tempFileName: 'notes.txt' } },
    { type: 'input_reaction', data: { reactionKey: '+1' } },
    { type: 'protocol_error', data: { reason: 'assistant_no_tool_call' } },
  ]);
  const agentInput = { source: 'webchat' };

  const defaults = await agent.buildStreamEventsPrompt('room', agentInput);
  assert.deepEqual(defaults.map(({ role }) => role), ['user', 'user', 'user', 'user']);

  agent.inputMessageRole = 'developer';
  agent.protocolErrorMessageRole = 'system';
  const configured = await agent.buildStreamEventsPrompt('room', agentInput);
  assert.deepEqual(configured.map(({ role }) => role), ['developer', 'developer', 'developer', 'system']);
  assert.deepEqual(configured.map(({ content }) => content), defaults.map(({ content }) => content));
});

test('empty output uses the same recovery instructions without suggesting a messaging tool', async (contextTest) =>
{
  const agent = new Agent();
  const pushEvent = contextTest.mock.fn();
  const warn = contextTest.mock.method(console, 'warn', () => {});
  await agent.onNoToolCallError({ source: 'matrix', pushEvent }, 'room', '');

  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(warn.mock.calls[0].arguments, ['[Agent] Rejected empty assistant response without a tool call [matrix/room]']);
  const [{ data }] = pushEvent.mock.calls[0].arguments;
  assert.deepEqual(data, { reason: 'assistant_no_tool_call', error: noToolCallRecovery, message: '' });
});