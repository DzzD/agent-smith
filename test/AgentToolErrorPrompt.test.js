import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentEventManager } from '../src/AgentEventManager.js';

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