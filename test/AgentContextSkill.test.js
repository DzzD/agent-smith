import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { DbQueryAgentEventLexicalSearch } from '../src/app/db/queries/DbQueryAgentEventLexicalSearch.js';
import { DbQueryAgentEventSemanticSearch } from '../src/app/db/queries/DbQueryAgentEventSemanticSearch.js';

const readTool = 'agent_context_get_stream_events';
const searchTool = 'agent_context_search_stream_events';

test('reads the requested persisted stream rather than the triggering stream', async (t) =>
{
  const agent = new Agent({ agentUid: 'test-agent' });
  const skill = agent.skills.get('AgentContextSkill');
  const events = [{ type: 'input_message', data: 'Earlier conversation' }];
  const getEvents = t.mock.fn(async () => events);
  agent.eventManager = { getEvents };

  const args = { source: 'webchat', streamId: 'assistants-labo', limit: null };
  const result = await skill.execute(readTool, args, { agentInput: { source: 'matrix' }, streamId: 'room' });

  assert.deepEqual(result, { events });
  assert.deepEqual(getEvents.mock.calls[0].arguments, ['webchat', 'assistants-labo', { activeOnly: false, limit: 10 }]);
  await assert.rejects(skill.execute(readTool, { ...args, limit: 51 }), /Invalid parameter "limit".*must be <= 50.*Do not omit it/);
  assert.equal(getEvents.mock.calls.length, 1);
  assert.equal(agent.findSkillByToolName('search_stream_events'), null);
});

test('looks up exactly one event from a trigger reference, including inactive history', async (t) =>
{
  const agent = new Agent();
  const toolName = 'agent_context_get_stream_event';
  const skill = agent.findSkillByToolName(toolName);
  const reference = { channel: 'webchat', streamId: 'watched', eventId: '051600ee-40a5-4576-afc0-062d9690e66c' };
  const event = { uuid: reference.eventId, type: 'input_message', data: 'Reply' };
  const getEvents = t.mock.fn(async () => [event]);
  agent.eventManager = { getEvents };

  assert.deepEqual(await skill.execute(toolName, reference), { event });
  assert.deepEqual(getEvents.mock.calls[0].arguments, ['webchat', 'watched', { activeOnly: false, eventId: reference.eventId }]);
  getEvents.mock.mockImplementation(async () => []);
  assert.deepEqual(await skill.execute(toolName, reference), { event: null });
});

test('explicitly imports a private file by its exact path from another channel into the calling stream', async (t) =>
{
  const agent = new Agent();
  const toolName = 'agent_context_get_stream_file';
  const skill = agent.findSkillByToolName(toolName);
  const args = { channel: 'matrix', streamId: 'same-id', inputTempFileName: 'reports/final/report.pdf' };
  const context = { agentInput: { source: 'webchat' }, streamId: 'same-id' };
  agent.eventManager = {};
  const data = Buffer.from([0, 128, 255]);
  const mimeType = 'application/pdf';
  const getFile = t.mock.fn(async () => ({ data, mimeType, scope: 'stream' }));
  const createFile = t.mock.fn(async () => {});
  agent.skills.set('TempFileManagerSkill', { _getFile: getFile, createFile });

  const result = await skill.execute(toolName, args, context);
  assert.deepEqual(getFile.mock.calls[0].arguments, [args.inputTempFileName, 'same-id', false, { agentInput: { source: 'matrix' } }]);
  assert.deepEqual(result, { tempFileName: args.inputTempFileName, mimeType, size: 3 });
  assert.deepEqual(createFile.mock.calls[0].arguments, [{
    streamId: 'same-id', tempFileName: args.inputTempFileName, mimeType, description: undefined, data, scope: 'stream',
  }, { agentInput: context.agentInput }]);

  const outputTempFileName = 'inbox/report.pdf';
  assert.deepEqual(await skill.execute(toolName, { ...args, outputTempFileName }, context), { tempFileName: outputTempFileName, mimeType, size: 3 });
  assert.equal(getFile.mock.calls[1].arguments[0], args.inputTempFileName);
  assert.equal(createFile.mock.calls[1].arguments[0].tempFileName, outputTempFileName);

  await assert.rejects(skill.execute(toolName, args, { ...context, streamId: Agent.GLOBAL_STREAM_ID }), /stream-local storage/);
  await assert.rejects(skill.execute(toolName, { ...args, streamId: Agent.GLOBAL_STREAM_ID }, context), /stream-local storage/);
  assert.equal(getFile.mock.calls.length, 2);
  getFile.mock.mockImplementation(async () => { throw new Error('File not found'); });
  await assert.rejects(skill.execute(toolName, args, context), /File not found/);
  assert.equal(createFile.mock.calls.length, 2);
});

test('explicitly sends a private copy to an existing destination, without overwriting or creating streams', async (t) =>
{
  const agent = new Agent();
  const toolName = 'agent_context_set_stream_file';
  const skill = agent.findSkillByToolName(toolName);
  const args = { channel: 'matrix', streamId: 'same-id', inputTempFileName: 'reports/final/report.pdf' };
  const context = { agentInput: { source: 'webchat' }, streamId: 'same-id' };
  const data = Buffer.from([0, 128, 255]);
  const mimeType = 'application/pdf';
  const getFile = t.mock.fn(async () => ({ data, mimeType, permanent: true, scope: 'stream' }));
  const createFile = t.mock.fn(async () => {});
  const resolveStream = t.mock.fn(async () => ({}));
  agent.eventManager = { resolveStream };
  agent.skills.set('TempFileManagerSkill', { _getFile: getFile, createFile });

  const { channel, streamId, inputTempFileName } = args;
  assert.deepEqual(await skill.execute(toolName, args, context), { channel, streamId, tempFileName: inputTempFileName, mimeType, size: 3 });
  assert.deepEqual(resolveStream.mock.calls[0].arguments, ['matrix', 'same-id', { create: false }]);
  assert.deepEqual(getFile.mock.calls[0].arguments, [inputTempFileName, 'same-id', false, { agentInput: context.agentInput }]);
  assert.deepEqual(createFile.mock.calls[0].arguments, [{
    streamId: 'same-id', tempFileName: inputTempFileName, mimeType, description: undefined, data, scope: 'stream',
  }, { agentInput: { source: 'matrix' } }]);

  const outputTempFileName = 'inbox/report.pdf';
  const renamed = await skill.execute(toolName, { ...args, outputTempFileName }, context);
  assert.equal(renamed.tempFileName, outputTempFileName);
  assert.equal(createFile.mock.calls[1].arguments[0].tempFileName, outputTempFileName);
  assert.equal(getFile.mock.calls[1].arguments[0], inputTempFileName);

  createFile.mock.mockImplementation(async () => { throw new Error('File path conflict'); });
  await assert.rejects(skill.execute(toolName, args, context), /File path conflict/);
  resolveStream.mock.mockImplementation(async () => null);
  await assert.rejects(skill.execute(toolName, args, context), /destination stream does not exist/);
  assert.equal(getFile.mock.callCount(), 3);
  assert.equal(createFile.mock.callCount(), 3);
});

test('search scopes results to the agent and optionally filters the source and stream', async (t) =>
{
  const agent = new Agent({ agentUid: 'test-agent', embeddingUrl: 'https://example.invalid', embeddingKey: 'test', embeddingModel: 'test' });
  const skill = agent.skills.get('AgentContextSkill');
  agent.eventManager = agent.createEventManager();
  agent.eventManager.agentUuid = '00000000-0000-4000-8000-000000000001';
  const createEmbeddings = t.mock.method(skill.embeddingClient, 'createEmbeddings', async () => ({ embeddings: [[1, 0]] }));
  const search = t.mock.method(DbQueryAgentEventSemanticSearch.prototype, 'search', async () => {});
  t.mock.method(DbQueryAgentEventSemanticSearch.prototype, 'next', async () => false);

  const args = { mode: 'semantic', query: 'previous conversation', source: null, streamId: null, limit: 4 };
  assert.deepEqual(await skill.execute(searchTool, args), { events: [] });
  await skill.execute(searchTool, { ...args, source: 'webchat', streamId: 'assistants-labo' });
  await assert.rejects(skill.execute(searchTool, { ...args, streamId: 'assistants-labo' }), /requires a source/);

  const options = { order: '"score" DESC, "sequence" DESC', limit: 4 };
  const params = ['[1,0]', agent.eventManager.agentUuid, 'test'];
  assert.deepEqual(search.mock.calls[0].arguments, ['', params, options]);
  assert.deepEqual(search.mock.calls[1].arguments, ['"source" = $4 AND "stream_id" = $5', [...params, 'webchat', 'assistants-labo'], options]);
  assert.equal(createEmbeddings.mock.calls.length, 2);
});

test('lexical search is available without embeddings and queries the selected persisted stream', async (t) =>
{
  const agent = new Agent({ agentUid: 'test-agent' });
  const skill = agent.skills.get('AgentContextSkill');
  agent.eventManager = agent.createEventManager();
  agent.eventManager.agentUuid = '00000000-0000-4000-8000-000000000001';
  const search = t.mock.method(DbQueryAgentEventLexicalSearch.prototype, 'search', async () => {});
  t.mock.method(DbQueryAgentEventLexicalSearch.prototype, 'next', async () => false);

  const args = { mode: 'lexical', query: '"réponse en double"', source: 'matrix', streamId: 'room', limit: null };
  assert.deepEqual(await skill.execute(searchTool, args), { events: [] });
  await assert.rejects(skill.execute(searchTool, { ...args, mode: 'semantic' }), /mode must be equal to one of the allowed values/);

  assert.deepEqual(search.mock.calls[0].arguments, [
    '"source" = $3 AND "stream_id" = $4',
    [args.query, agent.eventManager.agentUuid, 'matrix', 'room'],
    { order: '"score" DESC, "sequence" DESC', limit: 10 },
  ]);
});
