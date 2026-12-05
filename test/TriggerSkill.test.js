import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { DbManager } from '../src/app/db/DbManager.js';
import { AgentEvent } from '../src/app/db/models/AgentEvent.js';
import { AgentAgent } from '../src/app/db/models/AgentAgent.js';
import { AgentEventTrigger } from '../src/app/db/models/AgentEventTrigger.js';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

class TriggerTestInput extends AgentInput
{
  async startTask() {}
  async endTask() {}
}

class TriggerTestAgent extends Agent
{
  constructor(agentUid)
  {
    super({ agentUid, eventMaxSize: 700 });
    this.wakes = [];
    for (const source of ['browser_extension', 'matrix', 'task', 'calendar']) this.registerInput(new TriggerTestInput({ source }));
  }

  onInput(input)
  {
    this.wakes.push(input);
  }
}

test('persists private, scoped trigger notifications and reconstructs the same model context', async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  const previousDatabase = process.env.AGENT_PG_DB;
  process.env.AGENT_PG_DB = database.databaseName;
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  try
  {
    const agents = await Promise.all(['owner', 'other'].map(async uid =>
    {
      const model = new AgentAgent();
      model.uid = uid;
      await model.save();
      const agent = new TriggerTestAgent(uid);
      agent.eventManager = agent.createEventManager();
      await agent.eventManager.load();
      return agent;
    }));
    const [owner, other] = agents;
    const destination = owner.getInputBySource('browser_extension');
    const watched = owner.getInputBySource('matrix');
    const streamId = randomUUID();
    const watchedStreamId = 'replies';
    const sourceContext = { agentInput: destination, streamId };
    const skill = owner.skills.get('TriggerSkill');
    const otherSkill = other.skills.get('TriggerSkill');
    const args = {
      watchedChannel: 'matrix', watchedStreamId, eventType: 'input_message', description: 'Paul <équipe>',
      filters: { senderId: 'paul', parentMessageId: 'original', textContains: 'APPROUVÉ' },
    };

    for (const agent of agents)
    {
      await agent.getInputBySource('browser_extension').pushEvent({ type: 'input_message', streamId, data: 'Please watch replies' });
      await agent.getInputBySource('matrix').pushEvent({ type: 'input_message', streamId: watchedStreamId, data: 'Earlier message' });
    }
    await other.getInputBySource('matrix').pushEvent({ type: 'input_message', streamId: 'other-only', data: 'Other agent’s event' });
    await assert.rejects(skill.execute('trigger_create', { ...args, watchedStreamId: 'other-only' }, sourceContext), /must already exist/);
    for (const source of ['task', 'calendar'])
    {
      await assert.rejects(skill.execute('trigger_create', args, { agentInput: owner.getInputBySource(source), streamId }), /non-temporary/);
    }
    await assert.rejects(skill.execute('trigger_create', { ...args, eventType: 'trigger_event' }, sourceContext), /pattern/);

    const trigger = await skill.execute('trigger_create', args, sourceContext);
    assert.equal(trigger.wakeUp, true);
    assert.deepEqual(await skill.execute('trigger_list'), { triggers: [trigger] });
    assert.deepEqual(await otherSkill.execute('trigger_list'), { triggers: [] });
    assert.deepEqual(await otherSkill.execute('trigger_delete', { id: trigger.id }), { id: trigger.id, deleted: false });

    const quiet = await skill.execute('trigger_create', {
      ...args, eventType: 'input_reaction', filters: { data: { reactionKey: 'yes' } }, wakeUp: false,
    }, sourceContext);
    const expired = new AgentEventTrigger();
    const list = await AgentEventTrigger.list(owner.eventManager.agentUuid);
    const stored = list.find(entry => entry.id === trigger.id);
    Object.assign(expired, stored, { id: null, agentUuid: owner.eventManager.agentUuid, expiresAt: new Date(0) });
    await expired.save();

    const roundTrips = [];
    const push = owner.eventManager.push.bind(owner.eventManager);
    t.mock.method(owner.eventManager, 'push', async (...params) =>
    {
      const event = await push(...params);
      if (event.type === 'trigger_event') roundTrips.push(...owner.eventManager.buildEventsPrompt([event]));
      return event;
    });
    const attachments = t.mock.fn(async () => {});
    owner.skills.set('TempFileManagerSkill', { attachFilesToEvent: attachments });
    const message = {
      type: 'input_message', streamId: watchedStreamId, senderId: 'paul', parentMessageId: 'original', data: 'approuvé ]]> ' + 'x'.repeat(380),
      attachments: [{ tempFileName: 'notes.txt', storedInTempFile: true }],
    };
    await other.getInputBySource('matrix').pushEvent(message);
    await watched.pushEvent({ ...message, senderId: 'different' });
    await watched.pushEvent({ ...message, parentMessageId: 'different' });
    const { streamUuid, ...matched } = await watched.pushEvent(message);
    assert.equal(typeof matched.data, 'string');
    await watched.pushEvent({ type: 'input_reaction', streamId: watchedStreamId, data: { reactionKey: 'no' } });
    const reaction = await watched.pushEvent({ type: 'input_reaction', streamId: watchedStreamId, data: { reactionKey: 'yes', extra: 42 } });
    assert.equal(attachments.mock.calls.length, 5);
    assert.deepEqual(owner.wakes, [sourceContext]);
    assert.deepEqual(other.wakes, []);

    const control = owner.findSkillByToolName('send_internal_message');
    const privateText = 'When relevant, notify the source stream. ]]> Keep this private.';
    const sendInternal = (channel, targetId, message, context) =>
      control.execute('send_internal_message', { channel, streamId: targetId, message }, context);
    const watchedContext = { agentInput: watched, streamId: watchedStreamId };
    await assert.rejects(sendInternal('matrix', 'other-only', privateText, sourceContext), /does not exist on this agent/);
    await assert.rejects(sendInternal('browser_extension', streamId, 'x'.repeat(800), watchedContext), /event size limit/);
    const incoming = await sendInternal('browser_extension', streamId, privateText, watchedContext);
    await sendInternal('matrix', watchedStreamId, 'approuvé', sourceContext);
    assert.deepEqual(owner.wakes, [sourceContext, sourceContext, watchedContext]);

    const restarted = new TriggerTestAgent('owner');
    restarted.eventManager = restarted.createEventManager();
    await restarted.eventManager.load();
    const history = await restarted.eventManager.getEvents('browser_extension', streamId);
    const notifications = history.filter(event => event.type === 'trigger_event');
    assert.deepEqual(notifications.map(event => event.data.triggerId), [trigger.id, quiet.id]);
    assert.deepEqual(history.filter(event => event.type === 'internal_message').map(event => event.uuid), [incoming.eventId]);
    const context = await restarted.eventManager.buildStreamEventsPrompt('browser_extension', streamId);
    assert.match(context.at(-1).content, /<self_internal_message from="yourself" sourceChannel="matrix" sourceStreamId="replies">/);
    assert.ok(context.at(-1).content.endsWith('</self_internal_message>'));
    assert.match(context.at(-1).content, /When relevant, notify the source stream\. \]\]\]\]><!\[CDATA\[> Keep this private\./);
    assert.deepEqual(notifications[0].data.event, JSON.parse(JSON.stringify(matched)));
    assert.equal(notifications[1].data.event.uuid, reaction.uuid);
    assert.deepEqual(restarted.eventManager.buildEventsPrompt(notifications), roundTrips);
    assert.match(roundTrips[0].content, /<description>Paul &lt;équipe&gt;<\/description>/);
    assert.match(roundTrips[0].content, new RegExp(`eventId="${matched.uuid}"`));
    const sourceStream = await owner.eventManager.resolveStream('browser_extension', streamId, { create: false });
    assert.deepEqual((await AgentEvent.browserExtensionHistory(sourceStream.uuid, null)).messages.map(e => e.message), ['Please watch replies']);

    const restartedSkill = restarted.skills.get('TriggerSkill');
    assert.equal((await restartedSkill.execute('trigger_list')).triggers.length, 3);
    assert.deepEqual(await restartedSkill.execute('trigger_delete', { id: trigger.id }), { id: trigger.id, deleted: true });
    await watched.pushEvent(message);
    assert.equal((await owner.eventManager.getEvents('browser_extension', streamId)).length, history.length);
    await sourceStream.delete();
    assert.deepEqual(await restartedSkill.execute('trigger_list'), { triggers: [] });
  }
  finally
  {
    await DbManager.removeDatabase(database.databaseName);
    if (previousDatabase === undefined) delete process.env.AGENT_PG_DB;
    else process.env.AGENT_PG_DB = previousDatabase;
  }
});

test('trigger notifications queued during a turn do not execute concurrently on that stream', { timeout: 3000 }, async () =>
{
  const agent = new Agent();
  const input = new TriggerTestInput({ source: 'matrix' });
  agent.registerInput(input);
  const held = Promise.withResolvers();
  const second = Promise.withResolvers();
  const events = [];
  const streamId = 'source';
  let runs = 0;
  agent.eventManager = { push: async event => { events.push(event); return event; } };
  agent.runTask = async ({ agentInput, streamId: runningStream }) =>
  {
    assert.equal(agentInput, input);
    assert.equal(runningStream, streamId);
    if (++runs === 1) await held.promise;
    else second.resolve(events.length);
  };
  agent.onInput({ agentInput: input, streamId });
  try
  {
    await input.injectTriggerEvent({ id: randomUUID(), description: 'Watch', sourceStreamId: streamId, sourceStreamUuid: randomUUID(), wakeUp: true },
      { uuid: randomUUID(), source: 'webchat', streamId: 'watched', type: 'input_message', data: 'reply' });
    assert.equal(runs, 1);
  }
  finally
  {
    held.resolve();
  }
  assert.equal(await second.promise, 1);
  assert.equal(runs, 2);
});
