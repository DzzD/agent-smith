import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { AgentSkill } from '../src/AgentSkill.js';

class TaskLimitInput extends AgentInput
{
  constructor()
  {
    super({ source: 'task-limit-test' });
    this.events = [];
  }

  async pushEvent(event)
  {
    this.events.push(event);
    return event;
  }
}

class TaskLimitSkill extends AgentSkill
{
  description = 'Executes configurable results for agent loop tests.';

  constructor()
  {
    super();
    this.results = [];
    this.tools = [{
      type: 'function',
      name: 'task_limit_test',
      description: 'Returns the next configured result.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
    }];
  }

  async task_limit_test()
  {
    return this.results.shift() ?? { ok: true };
  }
}

const success = () => ({ ok: true });
const failure = () => ({ ok: false, error: { message: 'Expected test failure' } });

function createHarness(t, settings = {})
{
  const agent = new Agent({ maxErrorsPerTool: 100, ...settings });
  const skill = new TaskLimitSkill();
  const input = new TaskLimitInput();
  agent.registerSkill(skill);
  t.mock.method(console, 'log', () => {});
  let callId = 0;
  const execute = async (results) =>
  {
    skill.results = [...results];
    const toolCalls = results.map(() => ({
      call_id: `call-${++callId}`,
      name: 'task_limit_test',
      arguments: '{}',
    }));
    return agent.executeToolCalls(input, 'stream', toolCalls, execute.state);
  };
  execute.state = {
    loadedSkillNames: new Set([skill.name]),
    errorCountsByTool: new Map(),
    totalErrorCount: 0,
    consecutiveSuccessCount: 0,
    stop: false,
    stopReason: null,
    stopToolName: null,
  };
  return { agent, input, execute };
}

test('agent task limits default to 300 turns and recovery after three successes', () =>
{
  const agent = new Agent();
  assert.equal(agent.maxIterations, 300);
  assert.equal(agent.errorRecoverySuccessCount, 3);
  assert.equal(agent.maxErrorsPerTask, 15);
  assert.throws(() => new Agent({ errorRecoverySuccessCount: 0 }), /errorRecoverySuccessCount must be a positive integer/);
  assert.throws(() => new Agent({ maxIterations: 0 }), /maxIterations must be a positive integer/);
});

test('runtime state displays current, maximum and remaining task turns', () =>
{
  const agent = new Agent();
  const input = new TaskLimitInput();
  const prompt = agent.buildRuntimeStatePrompt(input, 'stream', null, { current: 26, max: 300, remaining: 274 });
  assert.match(prompt, /<task_progress>turn#26 of 300 max allowed, remaining 274 turns<\/task_progress>/);
  assert.doesNotMatch(agent.buildRuntimeStatePrompt(input, 'stream'), /<task_progress>/);
});

test('three consecutive successful calls recover one old error without going below zero', async (t) =>
{
  const { execute } = createHarness(t);
  execute.state.totalErrorCount = 2;

  await execute([success(), success()]);
  assert.equal(execute.state.totalErrorCount, 2);
  assert.equal(execute.state.consecutiveSuccessCount, 2);

  await execute([success()]);
  assert.equal(execute.state.totalErrorCount, 1);
  assert.equal(execute.state.consecutiveSuccessCount, 0);

  await execute([success(), success(), success(), success()]);
  assert.equal(execute.state.totalErrorCount, 0);
  assert.equal(execute.state.consecutiveSuccessCount, 0);

  await execute([success(), success(), success()]);
  assert.equal(execute.state.totalErrorCount, 0);
});

test('isolated errors recover while repeated errors still stop the task', async (t) =>
{
  const { execute } = createHarness(t);

  for (let index = 0; index < 20; index++)
  {
    await execute([failure()]);
    await execute([success(), success(), success()]);
    assert.equal(execute.state.stop, false);
    assert.equal(execute.state.totalErrorCount, 0);
  }

  for (let index = 0; index < 20; index++)
  {
    await execute([failure()]);
    await execute([success(), success()]);
    if (execute.state.stop) break;
  }

  assert.equal(execute.state.totalErrorCount, 15);
  assert.equal(execute.state.stop, true);
  assert.equal(execute.state.stopReason, 'max_errors_per_task');
});

test('a mixed batch counts its failure and resets recovery progress', async (t) =>
{
  const { execute } = createHarness(t);
  execute.state.totalErrorCount = 5;
  execute.state.consecutiveSuccessCount = 2;

  await execute([success(), failure(), success()]);
  assert.equal(execute.state.totalErrorCount, 6);
  assert.equal(execute.state.consecutiveSuccessCount, 0);
  assert.equal(execute.state.stop, false);

  execute.state.stop = true;
  execute.state.stopReason = 'max_errors_per_task';
  await execute([success(), success(), success()]);
  assert.equal(execute.state.totalErrorCount, 6);
  assert.equal(execute.state.stop, true);
  assert.equal(execute.state.stopReason, 'max_errors_per_task');
});

test('runTask allows exactly 300 turns and injects progress into every context', async (t) =>
{
  const { agent, input } = createHarness(t);
  const progress = [];
  let contextNumber = 0;
  t.mock.method(agent, 'getContext', async (streamId, events, agentInput, taskProgress) =>
  {
    progress.push(taskProgress);
    const history = [{ role: 'user', content: `context-${++contextNumber}` }];
    return {
      systemPrompt: '',
      skillsPrompt: '',
      memoryMessage: null,
      memorySections: {},
      runtimeProtocolMessage: null,
      userPrompt: [...history, { role: 'system', content: 'runtime' }],
      loadedSkillNames: new Set(),
      streamEventsPrompt: history,
    };
  });
  t.mock.method(agent, 'buildModelTools', () => []);
  t.mock.method(agent, 'executeToolCalls', async () => [{ result: success() }]);
  let modelCalls = 0;
  const client = {
    averageCharsPerToken: 4,
    getContextTokenSize: () => 1,
    generate: async () =>
    {
      modelCalls++;
      return {
        choices: [{ message: { tool_calls: [{ id: 'next', function: { name: 'task_limit_test', arguments: '{}' } }] } }],
      };
    },
  };
  t.mock.method(agent, 'getModelClient', () => client);
  let maxIterationsReached = 0;
  t.mock.method(agent, 'onMaxIterationsReached', async () => { maxIterationsReached++; });

  await agent.runTask({ agentInput: input, streamId: 'stream' });

  assert.equal(modelCalls, 300);
  assert.equal(maxIterationsReached, 1);
  assert.equal(progress.length, 300);
  assert.deepEqual(progress[0], { current: 1, max: 300, remaining: 299 });
  assert.deepEqual(progress.at(-1), { current: 300, max: 300, remaining: 0 });
});
