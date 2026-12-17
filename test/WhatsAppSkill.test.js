import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { WhatsAppSkill } from '../src/skills/ext/WhatsAppSkill.js';

test('WhatsApp delivers to the destination agent context without a transport echo', async (testContext) =>
{
  const agent = new Agent();
  const input = new AgentInput({ source: 'whatsapp' });
  agent.registerInput(input);
  const push = testContext.mock.fn(async event => event);
  agent.eventManager = { push };
  const wake = testContext.mock.method(agent, 'onInput', () => {});
  const skill = new WhatsAppSkill({ whatsAppClient: {
    sendMessage: async () => ({ messageId: 'sent' }), extractMessageId: result => result.messageId,
  } });
  skill.agent = agent;
  const args = { recipientId: 'destination', message: 'Scheduled update' };

  await skill.send_whatsapp_message(args, { agentInput: { source: 'calendar' }, streamId: 'task' });
  await skill.send_whatsapp_message(args, { agentInput: input, streamId: args.recipientId });

  assert.equal(push.mock.calls.length, 1);
  const [event] = push.mock.calls[0].arguments;
  assert.equal(event.type, 'output_message');
  assert.equal(event.source, 'whatsapp');
  assert.equal(event.streamId, args.recipientId);
  assert.equal(event.messageId, 'sent');
  assert.equal(event.data, args.message);
  assert.equal(wake.mock.calls.length, 0);
  const [message] = agent.createEventManager().buildEventsPrompt([event]);
  assert.equal(message.role, 'assistant');
  assert.match(message.content, /<previously_sent_message/);
});