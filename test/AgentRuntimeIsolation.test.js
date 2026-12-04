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

