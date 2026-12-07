import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';

class RuntimeTestAgent extends Agent
{
  constructor()
  {
    super({ agentUid: 'runtime-test' });
    this.processed = [];
  }

  async runTask({ agentInput, streamId })
  {
    this.processed.push(`${agentInput.source}:${streamId}`);
  }
}

class RuntimeTestInput extends AgentInput
{
  constructor(source)
  {
    super({ source });
  }
}

test('lists registered communication sources once, even without message history', async () =>
{
  const agent = new RuntimeTestAgent();
  const toolName = 'agent_communication_list_sources';
  const skill = agent.findSkillByToolName(toolName);
  assert.deepEqual(await skill.execute(toolName), { sources: [] });

  for (const source of ['matrix', 'browser_extension', 'webchat', 'whatsapp', 'browser_extension'])
  {
    agent.registerInput(new RuntimeTestInput(source));
  }

  assert.deepEqual(await skill.execute(toolName), { sources: ['matrix', 'browser_extension', 'webchat', 'whatsapp'] });
});

test('appends the current server instant in the agent time zone and refreshes it on each build', async (t) =>
{
  const agent = new Agent({ timeZone: 'Europe/Paris' });
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-29T00:59:59.123Z') });

  const before = await agent.buildEndContextPrompt('webchat', 'room');
  assert.match(before, /<current_datetime>2026-03-29T01:59:59\.123\+01:00<\/current_datetime>\s*<\/runtime_protocol>$/);

  t.mock.timers.tick(1000);
  const after = await agent.buildEndContextPrompt('webchat', 'room');
  assert.match(after, /<current_datetime>2026-03-29T03:00:00\.123\+02:00<\/current_datetime>\s*<\/runtime_protocol>$/);
  assert.match(agent.startContextPrompt, /default time zone is Europe\/Paris/);
  assert.equal(agent.findSkillByToolName('agent_get_current_time'), null);
  assert.throws(() => new Agent({ timeZone: 'Invalid/Zone' }), /IANA time zone/);
});

test('refreshes stream trigger state in the runtime protocol without disclosing incoming descriptions', async (t) =>
{
  const agent = new Agent();
  const outgoing = {
    id: 'out', sourceChannel: 'webchat', sourceStreamId: 'room', watchedChannel: 'matrix', watchedStreamId: 'other"',
    eventType: 'input_message', filters: { textContains: '<ok>' }, description: 'Follow up & close',
  };
  const incoming = {
    ...outgoing, id: 'in', sourceChannel: 'matrix', sourceStreamId: 'room', watchedChannel: 'webchat', watchedStreamId: 'room',
    description: 'Private source intent',
  };
  let triggers = [outgoing, incoming];
  const list = t.mock.method(agent.triggerManager, 'listActiveForStream', async () => triggers);

  const before = await agent.buildEndContextPrompt('webchat', 'room');
  assert.deepEqual(list.mock.calls[0].arguments, ['webchat', 'room']);
  assert.match(before, /<outgoing>\s*<trigger id="out" channel="matrix" streamId="other&quot;">/);
  assert.match(before, /<incoming>\s*<trigger id="in" channel="matrix" streamId="room">/);
  assert.ok(before.includes('<filter>{"eventType":"input_message","textContains":"&lt;ok&gt;"}</filter>'));
  assert.match(before, /<description>Follow up &amp; close<\/description>/);
  assert.doesNotMatch(before, /Private source intent/);
  assert.match(before, /<\/stream_triggers>\s*<current_datetime>/);

  triggers = [incoming];
  assert.doesNotMatch(await agent.buildEndContextPrompt('webchat', 'room'), /<outgoing>/);
  triggers = [];
  assert.doesNotMatch(await agent.buildEndContextPrompt('webchat', 'room'), /<stream_triggers>/);
});

test('isolates equal stream ids across channels', async () =>
{
  const agent = new RuntimeTestAgent();
  const matrix = new RuntimeTestInput('matrix');
  const webchat = new RuntimeTestInput('webchat');
  agent.registerInput(matrix);
  agent.registerInput(webchat);

  matrix.addStream('same-id');
  webchat.addStream('same-id');
  agent.pendingStreams.add(agent.getStreamKey(matrix, 'same-id'));
  agent.pendingStreams.add(agent.getStreamKey(webchat, 'same-id'));

  await Promise.all([
    agent.processPendingStream(matrix, 'same-id'),
    agent.processPendingStream(webchat, 'same-id'),
  ]);

  assert.deepEqual(new Set(agent.processed), new Set(['matrix:same-id', 'webchat:same-id']));
});

test('ignores legacy private cross-stream instructions when building model context', () =>
{
  const agent = new Agent();
  const messages = agent.createEventManager().buildEventsPrompt([{ type: 'internal_message', data: 'Old private instruction' }]);
  assert.deepEqual(messages, []);
});
