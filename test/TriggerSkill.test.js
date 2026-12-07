import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { WebChatInput } from '../src/inputs/WebChatInput.js';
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

test('observes WebChat events only after all attachments are linked and never observes an incomplete message', async (t) =>
{
  const agent = new TriggerTestAgent('webchat-trigger-test');
  const input = new WebChatInput({ webChatClient: { userId: 'agent' } });
  agent.registerInput(input);
  const linked = [];
  const observed = [];
  let failLink = false;
  agent.eventManager = { push: async event => ({ ...event, uuid: randomUUID(), streamUuid: 'watched' }) };
  agent.skills.set('TempFileManagerSkill', {
    temp_file_remove: async () => {},
    temp_file_create: async () => {},
    appendBuffer: async () => {},
    attachFilesToEvent: async ({ type }) =>
    {
      if (failLink && type === 'input_image') throw new Error('attachment link failed');
      linked.push(type);
    },
  });
  t.mock.method(agent.triggerManager, 'observe', async ({ type }) =>
  {
    observed.push({ type, linked: [...linked] });
  });
  const message = {
    streamId: 'room', messageId: 'message', userId: 'human', message: 'see attached',
    files: [
      { fileName: 'report.pdf', mimeType: 'application/pdf', dataBase64: 'AA==' },
      { fileName: 'image.png', mimeType: 'image/png', dataBase64: 'AA==' },
    ],
  };
  const types = ['input_message', 'input_file', 'input_image'];
  await input.handleMessage(message);
  assert.deepEqual(observed, types.map(type => ({ type, linked: types })));

  failLink = true;
  await assert.rejects(input.handleMessage({ ...message, messageId: 'incomplete' }), /attachment link failed/);
  assert.equal(observed.length, types.length);
  assert.equal(agent.wakes.length, 1);
});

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

    const restarted = new TriggerTestAgent('owner');
    restarted.eventManager = restarted.createEventManager();
    await restarted.eventManager.load();
    const history = await restarted.eventManager.getEvents('browser_extension', streamId);
    const notifications = history.filter(event => event.type === 'trigger_event');
    assert.deepEqual(notifications.map(event => event.data.triggerId), [trigger.id, quiet.id]);
    assert.deepEqual(notifications[0].data, {
      triggerId: trigger.id, description: args.description, channel: 'matrix', streamId: watchedStreamId, eventId: matched.uuid,
    });
    assert.equal(notifications[1].data.eventId, reaction.uuid);
    assert.deepEqual(restarted.eventManager.buildEventsPrompt(notifications), roundTrips);
    assert.match(roundTrips[0].content, /<description>Paul &lt;équipe&gt;<\/description>/);
    assert.match(roundTrips[0].content, new RegExp(`eventId="${matched.uuid}"`));
    assert.match(roundTrips[0].content, /<trigger_event .*channel="matrix" streamId="replies"/);
    assert.match(roundTrips[0].content, /Delete this trigger using trigger_delete if you no longer need it/);
    assert.doesNotMatch(roundTrips[0].content, /approuvé|notes\.txt/);
    const lookup = { channel: 'matrix', streamId: watchedStreamId, eventId: matched.uuid };
    const lookupTool = 'agent_context_get_stream_event';
    const contextSkill = restarted.findSkillByToolName(lookupTool);
    assert.equal((await contextSkill.execute(lookupTool, lookup)).event.data, message.data);
    assert.deepEqual(await contextSkill.execute(lookupTool, { ...lookup, streamId: 'other-only' }), { event: null });
    assert.deepEqual(await other.findSkillByToolName(lookupTool).execute(lookupTool, lookup), { event: null });
    const sourceStream = await owner.eventManager.resolveStream('browser_extension', streamId, { create: false });
    assert.deepEqual((await AgentEvent.browserExtensionHistory(sourceStream.uuid, null)).messages.map(e => e.message), ['Please watch replies']);

    const restartedSkill = restarted.skills.get('TriggerSkill');
    assert.equal((await restartedSkill.execute('trigger_list')).triggers.length, 3);
    const outgoing = await restarted.buildEndContextPrompt('browser_extension', streamId);
    const incoming = await restarted.buildEndContextPrompt('matrix', watchedStreamId);
    assert.match(outgoing, new RegExp(`<trigger id="${trigger.id}" channel="matrix" streamId="replies">`));
    assert.match(incoming, new RegExp(`<trigger id="${trigger.id}" channel="browser_extension" streamId="${streamId}">`));
    assert.ok(!outgoing.includes(expired.id));
    assert.ok(incoming.includes(quiet.id));
    assert.doesNotMatch(await other.buildEndContextPrompt('matrix', watchedStreamId), /<stream_triggers>/);
    assert.deepEqual(await restartedSkill.execute('trigger_delete', { id: trigger.id }), { id: trigger.id, deleted: true });
    assert.ok(!(await restarted.buildEndContextPrompt('matrix', watchedStreamId)).includes(trigger.id));
    assert.deepEqual(restarted.wakes, []);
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

test('trigger notifications stay private and queue behind a running turn without retriggering', { timeout: 3000 }, async (t) =>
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
  t.mock.method(agent.triggerManager, 'observe', () => assert.fail('Notifications must not be observed as input events.'));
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
    const eventId = randomUUID();
    const triggerId = randomUUID();
    await input.injectTriggerEvent({ id: triggerId, description: 'Watch', sourceStreamId: streamId, sourceStreamUuid: randomUUID(), wakeUp: true },
      { uuid: eventId, source: 'webchat', streamId: 'watched', type: 'input_message', data: 'private payload' });
    assert.equal(runs, 1);
    assert.deepEqual(events[0].data, { triggerId, description: 'Watch', channel: 'webchat', streamId: 'watched', eventId });
    const [notification] = agent.createEventManager().buildEventsPrompt(events);
    assert.match(notification.content, /<trigger_event .*channel="webchat" streamId="watched"/);
    assert.match(notification.content, /Delete this trigger using trigger_delete if you no longer need it/);
    assert.doesNotMatch(notification.content, /private payload/);
  }
  finally
  {
    held.resolve();
  }
  assert.equal(await second.promise, 1);
  assert.equal(runs, 2);
});
