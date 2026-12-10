import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { AgentSkill } from '../src/AgentSkill.js';
import { McpSkill } from '../src/skills/ext/McpSkill.js';

class ReportSkill extends AgentSkill
{
  constructor()
  {
    super();
    this.description = 'Looks up archived financial reports.';
    this.calls = [];
    this.tools = [{
      type: 'function',
      name: 'example_lookup',
      description: 'Finds a report by query and fiscal period.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          period: { type: 'array', prefixItems: [{ type: 'integer', minimum: 2000 }, { enum: ['annual', 'quarterly'] }], items: false },
        },
        required: ['query', 'period'],
        additionalProperties: false,
      },
      outputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    }];
  }

  get usage()
  {
    return 'Return only authorized report details.';
  }

  async example_lookup({ query }, { agentInput, streamId } = {})
  {
    if (agentInput?.source !== 'webchat')
    {
      throw new Error('Report access not authorized from this channel.');
    }

    this.calls.push({ query, streamId });
    return { query, cost: 0.02 };
  }
}

class MemoryInput extends AgentInput
{
  events = [];

  async pushEvent(event)
  {
    this.events.push(event);
  }

  async startSubTask() {}

  async endSubTask() {}
}

test('uses the same full parameter schema for native and on-demand tools', async () =>
{
  const agent = new Agent();
  const skill = new ReportSkill();
  const agentInput = new MemoryInput({ source: 'webchat' });
  const context = { agentInput, streamId: 'room' };
  const args = { query: '  budget  ', period: [2025, 'annual'] };
  const invalidArgs = { ...args, period: [1999, 'annual'] };
  agent.registerSkill(skill);
  assert.deepEqual(await skill.execute('example_lookup', args, context), { query: 'budget', cost: 0.02 });
  await assert.rejects(skill.execute('example_lookup', invalidArgs, context), /period\/0 must be >= 2000/);

  agent.registerSkill(skill, { loadOnDemand: true });
  const dispatcher = agent.skills.get('LazyLoadSkill');
  const dispatch = (args, loadedSkillNames, agentInput = context.agentInput) => dispatcher.execute(
    'agent_skill_tool_call', { toolName: 'example_lookup', arguments: args }, { ...context, agentInput, loadedSkillNames }
  );
  const loaded = new Set([skill.name]);
  assert.deepEqual(await dispatch(args, loaded), { query: 'budget', cost: 0.02 });
  await assert.rejects(dispatch(invalidArgs, loaded), /period\/0 must be >= 2000/);
  await assert.rejects(dispatch(args, new Set()), /inactive on-demand tool/);
  await assert.rejects(dispatch(args, loaded, new MemoryInput({ source: 'matrix' })), /not authorized/);
  assert.deepEqual(skill.calls, [{ query: 'budget', streamId: 'room' }, { query: 'budget', streamId: 'room' }]);
});

test('rejects missing or blank descriptions at registration', () =>
{
  const agent = new Agent();
  const skill = new AgentSkill();
  assert.throws(() => agent.registerSkill(skill), /Skill "AgentSkill" requires a non-empty description/);
  skill.description = '   ';
  assert.throws(() => agent.registerSkill(skill, { loadOnDemand: true }), /requires a non-empty description/);
  assert.equal(agent.skills.has(skill.name), false);
});

test('paginates catalogue listings and keyword searches without loading skills', async (t) =>
{
  const agent = new Agent();
  const search = (args) => agent.skills.get('LazyLoadSkill').execute('agent_skill_search', args);
  assert.deepEqual(await search({}), { skills: [] });

  const load = t.mock.method(ReportSkill.prototype, 'load');
  const reportNames = Array.from({ length: 21 }, (_, index) => `Archive${String(index).padStart(2, '0')}`);
  for (const name of [...reportNames].reverse())
  {
    const skill = new ReportSkill();
    Object.defineProperty(skill, 'name', { value: name });
    skill.description += ' Additional details.'.repeat(25);
    agent.registerSkill(skill, { loadOnDemand: true });
  }
  const other = new AgentSkill();
  other.description = 'Converts audio.';
  agent.registerSkill(other, { loadOnDemand: true });
  agent.registerSkill(new ReportSkill());

  const first = await search({});
  const last = await search({ offset: first.nextOffset });
  assert.equal(first.nextOffset, 20);
  assert.deepEqual([...first.skills, ...last.skills].map(({ skillName }) => skillName), [other.name, ...reportNames]);
  assert.equal('nextOffset' in last, false);
  assert.equal(first.skills[1].description.length, 400);

  const query = 'financial reports';
  const matches = await search({ query });
  const remaining = await search({ query, offset: matches.nextOffset });
  assert.deepEqual([...matches.skills, ...remaining.skills].map(({ skillName }) => skillName), reportNames);
  assert.deepEqual(await search({ query: 'spreadsheet' }), { skills: [] });
  await assert.rejects(search({ offset: -1 }), /Invalid parameter "offset".*must be >= 0.*Retry without this parameter/);
  assert.equal(load.mock.callCount(), 0);
});

test('lists on-demand skill metadata and redirects provider calls without changing declared tools', async (t) =>
{
  const agent = new Agent({ openAIModel: 'configured-model' });
  const skill = new ReportSkill();
  const webchat = new MemoryInput({ source: 'webchat' });
  const matrix = new MemoryInput({ source: 'matrix' });
  const streamId = 'room';
  const events = agent.createEventManager();
  agent.registerInput(webchat).registerInput(matrix);
  agent.eventManager = events;
  t.mock.method(events, 'buildStreamEventsPrompt', async (source) => events.buildEventsPrompt(agent.getInputBySource(source).events));
  const initial = await agent.getContext(streamId, [], webchat);
  const declared = agent.buildModelTools(initial.loadedSkillNames, streamId);
  skill.description += ' Matches A & B < C.';
  agent.registerSkill(skill, { loadOnDemand: true });
  const { systemPrompt } = await agent.getContext(streamId, [], webchat);
  const warn = t.mock.method(console, 'warn', () => {});
  const originalArgs = { query: 'budget', period: [2025, 'annual'] };
  const replies = [
    ['search', 'agent_skill_search', { query: 'Look up financial reports' }],
    ['load', 'agent_skill_load', { skillName: skill.name }],
    ['direct', 'example_lookup', originalArgs],
    ['malformed', 'example_lookup', '{'],
    ['native', 'agent_communication_list_sources', {}],
    ['yield', 'yield_until_next_event', {}],
  ];
  const requests = [];
  agent.openAIClient = {
    averageCharsPerToken: 4,
    getContextTokenSize: () => 0,
    async generate(options)
    {
      requests.push(options);
      const [id, name, args] = replies.shift();
      const toolCall = { id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } };
      return { model: 'provider-model', choices: [{ message: { tool_calls: [toolCall] } }] };
    },
  };
  await agent.runTask({ agentInput: webchat, streamId });
  assert.equal(replies.length, 0);
  assert.doesNotMatch(initial.systemPrompt, /ReportSkill|archived financial reports|authorized report details/);
  const catalogue = systemPrompt.match(/<lazyload>[\s\S]*?<\/lazyload>/)?.[0] ?? '';
  assert.match(catalogue, /^<lazyload>\s*<skill name="ReportSkill">Looks up archived financial reports\. Matches A &amp; B &lt; C\.<\/skill>\s*<\/lazyload>$/);
  assert.doesNotMatch(catalogue, /example_lookup|<functions>|<rules>/);
  assert.doesNotMatch(systemPrompt, /Return only authorized report details/);
  assert.deepEqual(requests.map(({ instructions, tools }) => ({ instructions, tools })),
    Array.from({ length: 6 }, () => ({ instructions: systemPrompt, tools: declared })));
  const declaredNames = declared.map(({ function: tool }) => tool.name);
  assert.ok(declaredNames.includes('agent_skill_load'));
  assert.ok(!declaredNames.includes('load_skill'));
  assert.ok(!declaredNames.includes('example_lookup'));

  const results = new Map(webchat.events.filter(({ type }) => type === 'tool_result').map(({ data }) => [data.call_id, data.result]));
  assert.deepEqual(results.get('search'), { skills: [{ skillName: skill.name, description: skill.description }] });
  assert.match(results.get('load').content, /Return only authorized report details/);
  assert.deepEqual(results.get('load').tools, skill.tools);
  assert.deepEqual(results.get('direct'), { query: 'budget', cost: 0.02 });
  assert.match(results.get('malformed').error.message, /arguments must be object/);
  assert.deepEqual(results.get('native'), { sources: ['webchat', 'matrix'] });
  const directCall = webchat.events.flatMap(({ type, data }) => type === 'tool_call' ? data : []).find(({ call_id }) => call_id === 'direct');
  assert.deepEqual(directCall, { call_id: 'direct', name: 'agent_skill_tool_call', arguments: { toolName: 'example_lookup', arguments: originalArgs } });
  assert.deepEqual(warn.mock.calls.map(({ arguments: [, detail] }) => detail), [
    { model: 'provider-model', toolName: 'example_lookup', callId: 'direct' },
    { model: 'provider-model', toolName: 'example_lookup', callId: 'malformed' },
  ]);

  const dispatcher = agent.skills.get('LazyLoadSkill');
  const dispatch = (agentInput) => dispatcher.execute(
    'agent_skill_tool_call', { toolName: 'example_lookup', arguments: originalArgs }, { agentInput, streamId }
  );
  assert.deepEqual(await (await agent.getContext(streamId, null, webchat)).loadedSkillNames, new Set([skill.name]));
  const historicalLoad = webchat.events.find(({ type, data }) => type === 'tool_call' && data.some(({ call_id }) => call_id === 'load'));
  historicalLoad.data[0].name = 'load_skill';
  assert.deepEqual(await dispatch(webchat), { query: 'budget', cost: 0.02 });
  await assert.rejects(dispatch(matrix), /inactive on-demand tool/);
  webchat.events = webchat.events.filter(({ type, data }) => type !== 'tool_result' || data.call_id !== 'load');
  await assert.rejects(dispatch(webchat), /inactive on-demand tool/);
});

test('validates MCP formats and isolates loaded MCP sessions across channels with the same stream ID', async (t) =>
{
  const agent = new Agent();
  const skill = new McpSkill({ name: 'ReportMcp', endpoint: 'https://example.invalid/mcp' });
  agent.registerSkill(skill, { loadOnDemand: true });
  const dispatcher = agent.skills.get('LazyLoadSkill');
  const schema = {
    type: 'object', properties: { id: { type: 'string', format: 'uuid' } }, required: ['id'], additionalProperties: false,
  };
  const initialize = t.mock.method(skill, '_loadStreamState', async (key) =>
  {
    const { tools, toolNameMap } = skill._buildDynamicTools([{ name: 'find', inputSchema: schema }]);
    skill.streamStates.set(key, { negotiatedProtocolVersion: '2025-11-25', tools, toolNameMap });
    return { ok: true };
  });
  const send = t.mock.method(skill, '_callTool', async (key, name, args) => ({ key, name, args }));
  const first = { streamId: 'room', agentInput: { source: 'webchat' }, loadedSkillNames: new Set() };
  const second = { ...first, agentInput: { source: 'matrix' } };
  const load = (context) => dispatcher.execute('agent_skill_load', { skillName: skill.name }, context);
  const result = await load(first);
  const toolName = result.tools.find(({ name }) => name.endsWith('_find')).name;
  const id = '00000000-0000-4000-8000-000000000001';
  const execute = (context, id) => dispatcher.execute('agent_skill_tool_call', { toolName, arguments: { id } }, {
    ...context, loadedSkillNames: new Set([skill.name]),
  });
  await assert.rejects(execute(first, 'not-a-uuid'), /must match format "uuid"/);
  await assert.rejects(execute(second, id), /inactive on-demand tool/);
  assert.equal(send.mock.calls.length, 0);
  await load(second);
  const [a, b] = await Promise.all([execute(first, id), execute(second, id)]);
  assert.equal(initialize.mock.calls.length, 2);
  assert.notEqual(a.key, b.key);
  assert.deepEqual(a.args, { id });
});
