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

test('exposes the current server instant and applies the requested time zone', async () =>
{
  const agent = new Agent({ timeZone: 'Asia/Tokyo' });
  const toolName = 'agent_get_current_time';
  const skill = agent.findSkillByToolName(toolName);
  const before = Date.now();
  const result = await skill.execute(toolName, { timeZone: 'Europe/Paris' });
  const instant = Date.parse(result.utc);
  assert.ok(instant >= before && instant <= Date.now());
  assert.equal(result.timeZone, 'Europe/Paris');
  assert.match(result.local, /\+0[12]:00$/);
  assert.equal(Date.parse(result.local), Math.floor(instant / 1000) * 1000);
  const defaultResult = await skill.execute(toolName);
  assert.equal(defaultResult.timeZone, 'Asia/Tokyo');
  assert.match(defaultResult.local, /\+09:00$/);
  assert.match(agent.startContextPrompt, /default time zone is Asia\/Tokyo/);
  assert.throws(() => new Agent({ timeZone: 'Invalid/Zone' }), /IANA time zone/);
  await assert.rejects(skill.execute(toolName, { timeZone: 'Invalid/Zone' }), /valid IANA time zone/);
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

  const tool = agent.findSkillByToolName('send_internal_message');
  const send = (message, overrides) => tool.execute('send_internal_message', { channel: 'webchat', streamId, message, ...overrides },
    { agentInput: source, streamId });
  await assert.rejects(send('Unknown conversation', { streamId: 'missing' }), /does not exist/);
  await assert.rejects(send('Unknown channel', { channel: 'other' }), /not registered/);
  await assert.rejects(send('Same stream', { channel: 'matrix' }), /different stream/);
  assert.deepEqual(events, []);
  assert.deepEqual(turns, []);

  assert.deepEqual(await send('First update'), { ok: true, eventId: 'event-1' });
  await firstTurn.promise;
  assert.deepEqual(await send('Second update'), { ok: true, eventId: 'event-2' });
  assert.deepEqual(turns, [['First update']]);
  assert.equal(agent.pendingStreams.has(agent.getStreamKey(target, streamId)), true);
  releaseTurn.resolve();
  await secondTurn.promise;
  assert.deepEqual(turns, [['First update'], ['First update', 'Second update']]);
  assert.ok(events.every(event => event.source === 'webchat' && event.sourceChannel === 'matrix' && event.sourceStreamId === streamId));
});

