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

test('plain text protocol error names the declared messaging skill tool for the current channel', async (contextTest) =>
{
  const agent = new Agent();
  const pushEvent = contextTest.mock.fn();
  const declaredTools = new Set(['send_webchat_message', 'send_matrix_message']);
  await agent.onNoToolCallError({ source: 'webchat', pushEvent }, 'room', 'The report is ready.', declaredTools);

  const [event] = pushEvent.mock.calls[0].arguments;
  const [message] = agent.createEventManager().buildEventsPrompt([event]);
  assert.equal(event.streamId, 'room');
  assert.match(message.content, /reason="assistant_text_without_tool_call"/);
  assert.match(message.content, /messaging skill tool "send_webchat_message"/);
  assert.match(message.content, /The report is ready\./);
  assert.match(message.content, /yield_until_next_event/);
  assert.doesNotMatch(message.content, /send_matrix_message/);
});

test('missing tool call does not recommend an undeclared tool for the current channel', async (contextTest) =>
{
  const agent = new Agent();
  const pushEvent = contextTest.mock.fn();
  await agent.onNoToolCallError({ source: 'matrix', pushEvent }, 'room', '', new Set(['send_webchat_message']));

  const [{ data }] = pushEvent.mock.calls[0].arguments;
  assert.equal(data.reason, 'assistant_no_tool_call');
  assert.match(data.error, /available messaging skill tool for the intended destination/);
  assert.doesNotMatch(data.error, /send_matrix_message|send_webchat_message/);
});