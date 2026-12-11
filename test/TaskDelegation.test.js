import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { TaskInput } from '../src/inputs/TaskInput.js';
import { WebChatInput } from '../src/inputs/WebChatInput.js';
import { TaskSkill } from '../src/skills/ext/TaskSkill.js';

test('yield ignores extra result and files outside a delegated task', async () =>
{
  const agent = new Agent();
  const agentInput = new AgentInput({ source: 'webchat' });
  const controlSkill = agent.skills.get('AgentControlSkill');

  const result = await controlSkill.execute('yield_until_next_event', { result: 'Fin.', files: ['report.txt'] }, { agentInput, streamId: 'room' });

  assert.deepEqual(result, { ok: true, controlAction: 'yield' });
});

test('delegation runs isolated streams in parallel and returns files before deleting child resources', async () =>
{
  const agent = new Agent();
  const parent = new AgentInput({ source: 'matrix' });
  const taskInput = new TaskInput({ maxDepth: 1 });
  agent.registerInput(parent).registerInput(taskInput).registerSkill(new TaskSkill({ taskInput }));
  const events = [];
  const deleted = [];
  const copied = [];
  const labels = new Map();
  parent.startSubTask = async (streamId, label, callId) => labels.set(callId, { streamId, label });
  const relayedLabels = [];
  parent.updateSubTaskLabel = async (...args) => relayedLabels.push(args);
  agent.eventManager = {
    push: async event => { events.push(event); return event; },
    deleteTaskStream: async id => deleted.push(id),
  };
  agent.skills.set('TempFileManagerSkill', {
    isLoaded: () => false,
    attachFilesToEvent: async () => {},
    _getFile: async (name, streamId, allowGlobalFallback, context) =>
    {
      assert.equal(allowGlobalFallback, false);
      assert.equal(deleted.includes(streamId), false);
      if (name === 'source.csv')
      {
        assert.equal(context.agentInput, parent);
        assert.equal(streamId, 'parent-room');
        return { name, mimeType: 'text/csv', data: Buffer.from('a,b') };
      }
      assert.equal(context.agentInput, taskInput);
      return { name, mimeType: 'text/plain', data: Buffer.from('contents') };
    },
    createFile: async (file, context) => copied.push({ file, context }),
  });
  const bothStarted = Promise.withResolvers();
  const release = Promise.withResolvers();
  const children = [];
  agent.runTask = async ({ agentInput, streamId }) =>
  {
    const childContext = { agentInput, streamId };
    children.push(streamId);
    if (children.length === 2) bothStarted.resolve();
    await release.promise;
    const { instructions } = events.find(event => event.streamId === streamId).data;
    await agentInput.startSubTask(streamId, 'reading private.txt', 'read', 'reading file');
    await agentInput.endSubTask(streamId, 'read');
    await assert.rejects(taskInput.delegate({ instructions: 'Nested' }, childContext), /depth limit/);
    await agent.callControlTool('yield_until_next_event', { result: instructions, files: ['report.txt'] }, childContext);
  };
  const state = { loadedSkillNames: new Set(), errorCountsByTool: new Map(), totalErrorCount: 0 };
  const batch = agent.executeToolCalls(parent, 'parent-room', [
    {
      name: 'create_task', call_id: 'first',
      arguments: JSON.stringify({ name: ' Comparer\nles devis ', instructions: 'First', context: 'Explicit background', files: ['source.csv'] }),
    },
    { name: 'create_task', call_id: 'second', arguments: JSON.stringify({ name: 'Vérifier les tarifs', instructions: 'Second' }) },
  ], state);
  await bothStarted.promise;
  assert.deepEqual(labels.get('first'), { streamId: 'parent-room', label: 'Comparer les devis' });
  assert.deepEqual(labels.get('second'), { streamId: 'parent-room', label: 'Vérifier les tarifs' });
  assert.equal(new Set(children).size, 2);
  assert.equal(events.some(event => event.type === 'tool_result'), false);
  release.resolve();
  const results = await batch;
  assert.deepEqual(results.map(entry => entry.result.result), ['First', 'Second']);
  assert.deepEqual(relayedLabels, []);
  assert.deepEqual(new Set(deleted), new Set(children));
  assert.ok(children.every(id => !taskInput.hasStream(id)));
  assert.equal(events.filter(event => event.streamId === 'parent-room' && event.type === 'input_message').length, 0);
  const firstChild = events.find(event => event.type === 'input_message' && event.data.instructions === 'First');
  const secondChild = events.find(event => event.type === 'input_message' && event.data.instructions === 'Second');
  assert.deepEqual(firstChild.data, { instructions: 'First', context: 'Explicit background' });
  assert.deepEqual(secondChild.data, { instructions: 'Second' });
  assert.deepEqual(firstChild.attachments, [
    { name: 'source.csv', tempFileName: 'source.csv', mimeType: 'text/csv', size: 3, storedInTempFile: true },
  ]);
  assert.equal(secondChild.attachments, undefined);
  const [inputCopy, ...outputCopies] = copied;
  assert.equal(inputCopy.context.agentInput, taskInput);
  assert.equal(inputCopy.file.streamId, firstChild.streamId);
  assert.equal(inputCopy.file.tempFileName, 'source.csv');
  assert.deepEqual(inputCopy.file.data, Buffer.from('a,b'));
  assert.equal(outputCopies.length, 2);
  for (const { file, context } of outputCopies)
  {
    assert.equal(context.agentInput, parent);
    assert.equal(file.streamId, 'parent-room');
    assert.ok(results.some(entry => entry.result.files[0].tempFileName === file.tempFileName));
  }
});

test('WebChat shows ordered progress on the existing row for each delegated stream', { timeout: 5000 }, async () =>
{
  const agent = new Agent();
  const updates = [];
  const firstUpdate = Promise.withResolvers();
  const deliverFirst = Promise.withResolvers();
  const parent = new WebChatInput({ webChatClient: {
    async sendTypingSubTask(streamId, { action, taskUid, label, status })
    {
      if (label === '🕵️ Searching agent : web search')
      {
        firstUpdate.resolve();
        await deliverFirst.promise;
      }
      updates.push({ streamId, action, taskUid, value: label ?? status });
    },
  } });
  const taskInput = new TaskInput();
  agent.registerInput(parent).registerInput(taskInput).registerSkill(new TaskSkill({ taskInput }));
  const events = [];
  let firstChild;
  agent.eventManager = {
    push: async event => { events.push(event); return event; },
    deleteTaskStream: async () => {},
  };
  agent.runTask = async ({ agentInput, streamId }) =>
  {
    const { instructions } = events.find(event => event.streamId === streamId).data;
    if (instructions === 'Search')
    {
      firstChild = streamId;
      const search = agentInput.startSubTask(streamId, 'web search with private query', 'action', 'web search');
      await firstUpdate.promise;
      const read = agentInput.startSubTask(streamId, 'reading private.txt', 'read', 'reading file');
      await Promise.all([search, read]);
      await agentInput.endSubTask(streamId, 'action');
      await agentInput.endSubTask(streamId, 'read');
    }
    else if (instructions === 'Check')
    {
      await firstUpdate.promise;
      await agent.executeToolCalls(agentInput, streamId, [{
        name: 'create_task', call_id: 'nested', arguments: JSON.stringify({ name: 'Nested check', instructions: 'Nested' }),
      }], { loadedSkillNames: new Set(), errorCountsByTool: new Map(), totalErrorCount: 0 });
    }
    else
    {
      await agent.executeToolCalls(agentInput, streamId, [{
        name: 'agent_communication_list_sources', call_id: 'action', arguments: '{}',
      }], { loadedSkillNames: new Set(), errorCountsByTool: new Map(), totalErrorCount: 0 });
    }
    await agent.callControlTool('yield_until_next_event', { result: instructions }, { agentInput, streamId });
  };
  const state = { loadedSkillNames: new Set(), errorCountsByTool: new Map(), totalErrorCount: 0 };
  const batch = agent.executeToolCalls(parent, 'parent-room', [
    { name: 'create_task', call_id: '  first  ', arguments: JSON.stringify({ name: 'Searching agent', instructions: 'Search' }) },
    { name: 'create_task', call_id: 'second', arguments: JSON.stringify({ name: 'Checking agent', instructions: 'Check' }) },
  ], state);
  await firstUpdate.promise;
  await new Promise(resolve => setImmediate(resolve));
  const prematureUpdate = updates.some(entry => entry.taskUid === 'first' && entry.value === '🕵️ Searching agent : 💻 2 tasks running');
  deliverFirst.resolve();
  const results = await batch;
  assert.equal(prematureUpdate, false);
  await taskInput.updateSubTaskLabel(firstChild, 'late update', 'late');
  assert.deepEqual(results.map(entry => entry.result.result), ['Search', 'Check']);
  assert.ok(updates.every(entry => entry.streamId === 'parent-room'));
  assert.deepEqual([...new Set(updates.map(entry => entry.taskUid))], ['first', 'second']);
  assert.deepEqual(updates.filter(entry => entry.taskUid === 'first').map(({ action, value }) => [action, value]), [
    ['subtask_start', 'Searching agent'],
    ['subtask_start', '🕵️ Searching agent : web search'],
    ['subtask_start', '🕵️ Searching agent : 💻 2 tasks running'],
    ['subtask_start', '🕵️ Searching agent : reading file'],
    ['subtask_start', '🕵️ Searching agent'],
    ['subtask_end', 'success'],
  ]);
  assert.deepEqual(updates.filter(entry => entry.taskUid === 'second').map(({ action, value }) => [action, value]), [
    ['subtask_start', 'Checking agent'],
    ['subtask_start', '🕵️ Checking agent : create task'],
    ['subtask_start', '🕵️ Checking agent : 🕵️ Nested check : agent communication list sources'],
    ['subtask_start', '🕵️ Checking agent : 🕵️ Nested check'],
    ['subtask_start', '🕵️ Checking agent'],
    ['subtask_end', 'success'],
  ]);
});

test('a missing input file prevents the child from starting and cleans up earlier copies', async () =>
{
  const agent = new Agent();
  const parent = new AgentInput({ source: 'webchat' });
  const taskInput = new TaskInput();
  agent.registerInput(parent).registerInput(taskInput);
  const copies = new Map();
  agent.eventManager = {
    push: async () => assert.fail('No child event should be published.'),
    deleteTaskStream: async id => copies.delete(id),
  };
  agent.skills.set('TempFileManagerSkill', {
    _getFile: async (name, streamId, allowGlobalFallback) =>
    {
      assert.equal(streamId, 'parent-room');
      assert.equal(allowGlobalFallback, false);
      if (name === 'missing.txt') throw new Error('File not found: missing.txt');
      return { data: Buffer.from('contents') };
    },
    createFile: async file => copies.set(file.streamId, file),
  });

  await assert.rejects(taskInput.delegate({ instructions: 'Read these files', files: ['first.txt', 'missing.txt'] }, {
    agentInput: parent, streamId: 'parent-room',
  }), /File not found: missing\.txt/);
  assert.equal(copies.size, 0);
});

test('a rejected tool lifecycle hook does not abort or detach the other calls', async () =>
{
  const agent = new Agent();
  const parent = new AgentInput({ source: 'matrix' });
  agent.registerInput(parent);
  const events = [];
  let completed = false;
  const state = { loadedSkillNames: new Set(), errorCountsByTool: new Map(), totalErrorCount: 0 };
  const gate = Promise.withResolvers();
  parent.pushEvent = async event => events.push(event);
  parent.endSubTask = async (streamId, callId) =>
  {
    if (callId === 'broken') throw new Error('Lifecycle failure');
    await gate.promise;
    completed = true;
  };
  const pending = agent.executeToolCalls(parent, 'room', ['broken', 'waiting'].map(call_id => ({
    name: 'agent_communication_list_sources', call_id, arguments: '{}',
  })), state);
  gate.resolve();
  const results = await pending;
  assert.equal(completed, true);
  assert.match(results[0].result.error.message, /Lifecycle failure/);
  assert.deepEqual(results[1].result.sources, ['matrix']);
  assert.deepEqual(events.filter(event => event.type === 'tool_result').map(event => event.data.call_id), ['broken', 'waiting']);
});
