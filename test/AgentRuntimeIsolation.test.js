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

test('appends the current server instant in the agent time zone and refreshes it on each build', (t) =>
{
  const agent = new Agent({ timeZone: 'Europe/Paris' });
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-29T00:59:59.123Z') });

  const before = agent.buildEndContextPrompt('user');
  assert.match(before, /<current_datetime>2026-03-29T01:59:59\.123\+01:00<\/current_datetime>\s*<\/runtime_protocol>$/);

  t.mock.timers.tick(1000);
  const after = agent.buildEndContextPrompt('tool');
  assert.match(after, /<current_datetime>2026-03-29T03:00:00\.123\+02:00<\/current_datetime>\s*<\/runtime_protocol>$/);
  assert.match(agent.startContextPrompt, /default time zone is Europe\/Paris/);
  assert.equal(agent.findSkillByToolName('agent_get_current_time'), null);
  assert.throws(() => new Agent({ timeZone: 'Invalid/Zone' }), /IANA time zone/);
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

test('renders stored cross-stream instructions with their source and CDATA intact', () =>
{
  const agent = new Agent();
  const [entry] = agent.createEventManager().buildEventsPrompt([{
    type: 'internal_message',
    sourceChannel: 'matrix',
    sourceStreamId: 'review"&<ops>',
    data: 'Ask for a date.\nWhen they reply, report it. ]]> Keep this private.',
  }]);

  assert.deepEqual(entry, {
    role: 'user',
    content: [
      '<self_instruction from="yourself" sourceChannel="matrix" sourceStreamId="review&quot;&amp;&lt;ops&gt;">',
      '<![CDATA[Ask for a date.\nWhen they reply, report it. ]]]]><![CDATA[> Keep this private.]]>',
      '</self_instruction>',
    ].join('\n'),
  });
});

test('internal messages wake an idle stream and queue behind its running turn', { timeout: 3000 }, async (t) =>
{
  const agent = new Agent();
  const source = new RuntimeTestInput('matrix');
  const target = new RuntimeTestInput('webchat');
  agent.registerInput(source).registerInput(target);
  const streamId = 'same-id';
  const events = [];
  const turns = [];
  const firstTurn = Promise.withResolvers();
  const releaseTurn = Promise.withResolvers();
  const secondTurn = Promise.withResolvers();
  t.after(() => releaseTurn.resolve());
  agent.eventManager = {
    resolveStream: async (channel, id) => channel === 'webchat' && id === streamId ? { uuid: 'target-uuid' } : null,
    push: async (event, options) =>
    {
      assert.deepEqual(options, { existingStreamUuid: 'target-uuid' });
      const persisted = { ...event, uuid: `event-${events.length + 1}`, streamUuid: 'target-uuid' };
      events.push(persisted);
      return persisted;
    },
  };
  t.mock.method(agent.triggerManager, 'observe', () => assert.fail('Private messages must not invoke triggers.'));
  agent.runTask = async (input) =>
  {
    assert.deepEqual(input, { agentInput: target, streamId });
    turns.push(events.map(event => event.data));
    if (turns.length === 1)
    {
      firstTurn.resolve();
      await releaseTurn.promise;
    }
    else secondTurn.resolve();
  };

  const toolName = 'inject_stream_instruction';
  const tool = agent.findSkillByToolName(toolName);
  assert.equal(agent.findSkillByToolName('send_internal_message'), null);
  assert.equal(agent.getHumanReadableToolAction(toolName), '');
  const inject = (message, overrides) => tool.execute(toolName, { channel: 'webchat', streamId, message, ...overrides },
    { agentInput: source, streamId });
  await assert.rejects(inject('Unknown conversation', { streamId: 'missing' }), /does not exist/);
  await assert.rejects(inject('Unknown channel', { channel: 'other' }), /not registered/);
  await assert.rejects(inject('Same stream', { channel: 'matrix' }), /different stream/);
  assert.deepEqual(events, []);
  assert.deepEqual(turns, []);

  assert.deepEqual(await inject('First update'), { ok: true, eventId: 'event-1' });
  await firstTurn.promise;
  assert.deepEqual(await inject('Second update'), { ok: true, eventId: 'event-2' });
  assert.deepEqual(turns, [['First update']]);
  assert.equal(agent.pendingStreams.has(agent.getStreamKey(target, streamId)), true);
  releaseTurn.resolve();
  await secondTurn.promise;
  assert.deepEqual(turns, [['First update'], ['First update', 'Second update']]);
  assert.ok(events.every(event => event.source === 'webchat' && event.sourceChannel === 'matrix' && event.sourceStreamId === streamId));
});

