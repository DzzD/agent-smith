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

  const input = new RuntimeTestInput('webchat');
  const before = agent.buildRuntimeStatePrompt(input, 'room');
  assert.match(before, /<current_datetime>2026-03-29T01:59:59\.123\+01:00<\/current_datetime>/);

  t.mock.timers.tick(1000);
  const after = agent.buildRuntimeStatePrompt(input, 'room');
  assert.match(after, /<current_datetime>2026-03-29T03:00:00\.123\+02:00<\/current_datetime>/);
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
  assert.match(before, /Act only on unfinished user requests/);
  assert.match(before, /A successful messaging tool result means the reply was delivered\. Do not resend or summarize it unless the user asks\./);
  assert.match(before, /If nothing remains to do after delivery, call yield_until_next_event\./);
  assert.match(before, /<outgoing>\s*<trigger id="out" channel="matrix" streamId="other&quot;">/);
  assert.match(before, /<incoming>\s*<trigger id="in" channel="matrix" streamId="room">/);
  assert.ok(before.includes('<filter>{"eventType":"input_message","textContains":"&lt;ok&gt;"}</filter>'));
  assert.match(before, /<description>Follow up &amp; close<\/description>/);
  assert.doesNotMatch(before, /Private source intent/);
  assert.doesNotMatch(before, /<\/current_datetime>/);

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

test('sorts current stream members by last message, name and stable id before truncating', async (t) =>
{
  const agent = new Agent();
  const matrix = new RuntimeTestInput('matrix');
  const webchat = new RuntimeTestInput('webchat');
  const members = [
    { userId: 'z', name: 'Z last' }, { userId: 'a&"', name: 'A <&"' }, { userId: 'b', name: 'B' },
    { userId: 'same-2', name: 'Same name' }, { userId: 'same-1', name: 'Same name' },
    ...Array.from({ length: 10 }, (_, index) => ({ userId: `extra-${index}`, name: `X extra ${index}` })),
  ];
  t.mock.method(matrix, 'getStreamUsers', async () => members);
  t.mock.method(webchat, 'getStreamUsers', async () => []);
  agent.eventManager = {
    async getEvents(channel, streamId, filters)
    {
      assert.equal(channel, 'matrix');
      assert.equal(streamId, 'room');
      assert.deepEqual(filters, { activeOnly: false, types: ['input_message'] });
      return [
        { senderId: 'z', timestamp: '2026-01-03T00:00:00Z' },
        { senderId: 'b', createdAt: '2026-01-02T00:00:00Z' },
        { senderId: 'z', timestamp: '2026-01-01T00:00:00Z' },
        { senderId: 'a&"', timestamp: '2026-01-02T00:00:00Z' },
        { senderId: 'departed', timestamp: '2026-01-04T00:00:00Z' },
      ];
    },
  };

  const { systemPrompt, userPrompt: [first] } = await agent.getContext('room', [], matrix);
  assert.match(systemPrompt, /<current_stream_members> describes the participants/);
  assert.match(systemPrompt, /A direct greeting addressed to you by name warrants a brief reply, even when it comes from another agent\./);
  assert.match(systemPrompt, /A message you sent from another stream is already delivered, not a request to you\./);
  assert.equal(first.role, 'system');
  assert.match(first.content, /\n<current_stream_members count="15" truncated="true">/);
  assert.deepEqual([...first.content.matchAll(/<member id="([^"]+)"/g)].map((match) => match[1]), [
    'z', 'a&amp;&quot;', 'b', 'same-1', 'same-2', 'extra-0', 'extra-1', 'extra-2', 'extra-3', 'extra-4',
  ]);
  assert.match(first.content, /name="A &lt;&amp;&quot;"\/>/);
  assert.match(first.content, /And 5 more members\.\n<\/current_stream_members>$/);
  members.reverse();
  assert.deepEqual((await agent.getContext('room', [], matrix)).userPrompt[0], first);
  assert.match((await agent.getContext('room', [], webchat)).userPrompt[0].content, /count="0" truncated="false"/);
});

test('uses the agent subclass overrides for the stream members prompt and volatile role', async () =>
{
  const input = { source: 'matrix', buildStreamPrompt: () => '' };
  const membersPrompt = '<current_stream_members count="0" truncated="false"></current_stream_members>';
  class CustomAgent extends Agent
  {
    volatileMessageRole = 'user';

    async buildStreamMembersPrompt(agentInput, streamId)
    {
      assert.equal(agentInput, input);
      assert.equal(streamId, 'room');
      return membersPrompt;
    }
  }

  const { systemPrompt, userPrompt } = await new CustomAgent().getContext('room', [], input);
  const [members] = userPrompt;
  assert.match(systemPrompt, /The <runtime_state> block uses the system role\. Other volatile blocks use the user role\./);
  assert.equal(userPrompt.at(-1).role, 'system');
  assert.deepEqual(members, { role: 'user', content: `${Agent.VOLATILE_USER_MESSAGE_MARKER}\n${membersPrompt}` });
});

test('ignores legacy private cross-stream instructions when building model context', () =>
{
  const agent = new Agent();
  const messages = agent.createEventManager().buildEventsPrompt([{ type: 'internal_message', data: 'Old private instruction' }]);
  assert.deepEqual(messages, []);
});
