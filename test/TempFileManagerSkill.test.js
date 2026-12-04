import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentEventManager } from '../src/AgentEventManager.js';
import { TempFileManagerSkill } from '../src/skills/core/TempFileManagerSkill.js';
import { HttpSkill } from '../src/skills/ext/HttpSkill.js';

class FileReadFixture
{
  static createSkill(content, agent = new Agent())
  {
    const skill = new TempFileManagerSkill();
    agent.registerSkill(skill);
    skill._getFile = async () => ({ mimeType: 'text/plain', data: Buffer.from(content, 'utf8') });
    return skill;
  }
}

test('temp_file_read preserves the string result when the complete file fits', async () =>
{
  const skill = FileReadFixture.createSkill('first\nsecond\nthird');
  const result = await skill.temp_file_read({ tempFileName: 'notes.txt' });

  assert.equal(result, 'first\nsecond\nthird');
});

test('temp_file_read automatically paginates a 334-line file', async () =>
{
  const content = Array.from({ length: 334 }, (_, index) => `line-${String(index + 1).padStart(3, '0')}`).join('\n');
  const skill = FileReadFixture.createSkill(content, new Agent({ readingToolMaxSize: 340 }));
  const result = await skill.temp_file_read({ tempFileName: 'large.txt' });

  assert.equal(result.truncated, true);
  assert.equal(result.startLine, 1);
  assert.equal(result.endLine, 11);
  assert.equal(result.totalLineCount, 334);
  assert.equal(result.content, content.split('\n').slice(0, 11).join('\n'));
  assert.deepEqual(result.nextReadArguments, {
    tempFileName: 'large.txt',
    startLine: 12,
    endLine: 334,
    pagination: true,
  });
});

test('temp_file_read successive pages contain every line exactly once', async () =>
{
  const lines = Array.from({ length: 334 }, (_, index) => `line-${String(index + 1).padStart(3, '0')}`);
  const skill = FileReadFixture.createSkill(lines.join('\n'), new Agent({ readingToolMaxSize: 340 }));
  const readLines = [];
  let result = await skill.temp_file_read({ tempFileName: 'large.txt' });

  while (typeof result !== 'string')
  {
    readLines.push(...result.content.split('\n'));

    if (!result.truncated)
    {
      break;
    }

    result = await skill.temp_file_read(result.nextReadArguments);
  }

  assert.deepEqual(readLines, lines);
  assert.equal(result.truncated, false);
  assert.equal(result.endLine, 334);
  assert.equal(result.nextReadArguments, null);
});

test('temp_file_read paginates an explicit oversized range without exceeding its end', async () =>
{
  const lines = Array.from({ length: 40 }, (_, index) => `line-${index + 1}: ${'x'.repeat(30)}`);
  const skill = FileReadFixture.createSkill(lines.join('\n'), new Agent({ readingToolMaxSize: 350 }));
  const result = await skill.temp_file_read({ tempFileName: 'range.txt', startLine: 10, endLine: 25 });

  assert.equal(result.startLine, 10);
  assert.ok(result.endLine < 25);
  assert.equal(result.content, lines.slice(9, result.endLine).join('\n'));
  assert.equal(result.nextReadArguments.startLine, result.endLine + 1);
  assert.equal(result.nextReadArguments.endLine, 25);
});

test('temp_file_read defaults a missing endLine to 100 lines after startLine and reports the effective range', async () =>
{
  const lines = Array.from({ length: 200 }, (_, index) => `line-${index + 1}`);
  const skill = FileReadFixture.createSkill(lines.join('\n'));
  const result = await skill.temp_file_read({ tempFileName: 'range.txt', startLine: 75 });

  assert.equal(result.content, lines.slice(74, 175).join('\n'));
  assert.equal(result.truncated, false);
  assert.equal(result.startLine, 75);
  assert.equal(result.endLine, 175);
  assert.equal(result.totalLineCount, 200);
  assert.equal(result.nextReadArguments, null);
});

test('temp_file_read limits a default endLine to the actual last line', async () =>
{
  const lines = Array.from({ length: 150 }, (_, index) => `line-${index + 1}`);
  const skill = FileReadFixture.createSkill(lines.join('\n'));
  const result = await skill.temp_file_read({ tempFileName: 'range.txt', startLine: 125 });

  assert.equal(result.content, lines.slice(124).join('\n'));
  assert.equal(result.startLine, 125);
  assert.equal(result.endLine, 150);
});

test('temp_file_read includes line number prefixes in pagination size', async () =>
{
  const lines = Array.from({ length: 20 }, (_, index) => `value-${index + 1}`);
  const skill = FileReadFixture.createSkill(lines.join('\n'), new Agent({ readingToolMaxSize: 290 }));
  const result = await skill.temp_file_read({ tempFileName: 'numbered.txt', lineNumbers: true });

  assert.equal(result.content, '1 | value-1\n2 | value-2\n3 | value-3');
  assert.ok(AgentEventManager.formatResult(result, Number.MAX_SAFE_INTEGER).length <= skill.agent.readingToolMaxSize);
  assert.deepEqual(result.nextReadArguments, {
    tempFileName: 'numbered.txt',
    startLine: 4,
    endLine: 20,
    lineNumbers: true,
    pagination: true,
  });
});

test('temp_file_read rejects a single line exceeding the read limit', async () =>
{
  const skill = FileReadFixture.createSkill('x'.repeat(400), new Agent({ readingToolMaxSize: 350 }));

  await assert.rejects(
    skill.temp_file_read({ tempFileName: 'single-line.txt' }),
    /pagination by lines is impossible.*temp_file_search.*specialized tool/i,
  );
});

test('temp_file_read keeps line pages within the agent event budget even when text fits the character budget', async () =>
{
  const lines = Array.from({ length: 30 }, (_, index) => `${index}: ${'漢'.repeat(60)}\u0001`);
  const content = lines.join('\n');
  const agent = new Agent({ maxContextSize: 125_000, readingToolMaxSize: '2%', eventMaxSize: 1_500 });
  const skill = FileReadFixture.createSkill(content, agent);
  const context = { streamId: 'room', agentInput: { source: 'webchat' }, callId: 'read', calledToolName: 'temp_file_read' };
  const allLines = [];
  let args = { tempFileName: 'large.txt' };
  while (args)
  {
    const result = await skill.temp_file_read(args, context);
    const event = AgentEventManager.prepareEvent({
      source: context.agentInput.source, type: 'tool_result', streamId: context.streamId,
      senderId: 'assistant', senderName: agent.name, dataType: 'json', prompt: '',
      data: { call_id: context.callId, name: context.calledToolName, result, durationMs: 0 },
    });
    assert.ok(AgentEventManager.measureEvent(event) <= agent.eventMaxSize);
    assert.equal(result.startLine, allLines.length + 1);
    allLines.push(...result.content.split('\n'));
    assert.equal(result.endLine, allLines.length);
    args = result.nextReadArguments;
  }
  assert.deepEqual(allLines, lines);
  assert.equal(await skill.temp_file_read({ tempFileName: 'large.txt', applyLimit: false }, context), content);
});

test('temp_file_search is offloaded when its UTF-8 event exceeds the agent limit', async (t) =>
{
  const text = '漢'.repeat(800);
  const agent = new Agent({ inlineToolMaxSize: 9_000, eventMaxSize: 2_000 });
  const skill = FileReadFixture.createSkill(text, agent);
  t.mock.method(skill, '_getReadableFiles', async () => new Map([['notes.txt', { mimeType: 'text/plain' }]]));
  t.mock.method(skill, 'temp_file_remove', async () => {});
  t.mock.method(skill, 'temp_file_create', async () => {});
  const append = t.mock.method(skill, 'appendBuffer', async () => {});
  const events = [];
  const input = { source: 'webchat', startSubTask: async () => {}, endSubTask: async () => {}, pushEvent: async event => events.push(event) };
  const toolCalls = [{ call_id: 'search', name: 'temp_file_search', arguments: JSON.stringify({ name: 'notes.txt', pattern: '漢' }) }];
  const [execution] = await agent.executeToolCalls(input, 'room', toolCalls, { errorCountsByTool: new Map(), totalErrorCount: 0 });
  const resultEvent = events.find(event => event.type === 'tool_result');
  assert.equal(execution.result, `notes.txt:1: ${text}`);
  assert.equal(append.mock.callCount(), 1);
  const [{ tempFileName, data }] = append.mock.calls[0].arguments;
  assert.equal(data.toString(), execution.result);
  assert.equal(resultEvent.data.result.tempFileName, tempFileName);
  assert.equal(resultEvent.data.result.storedInTempFile, true);
  assert.ok(AgentEventManager.measureEvent(AgentEventManager.prepareEvent({ source: input.source, ...resultEvent })) <= agent.eventMaxSize);
});

test('HTTP auto mode uses the agent budget and saves the body in its original format', async (t) =>
{
  const agent = new Agent({ maxContextSize: 10_000, inlineToolMaxSize: '4%' });
  const skill = new HttpSkill();
  agent.registerSkill(skill);
  const url = 'https://example.test/notes.txt';
  const body = 'x'.repeat(1500);
  t.mock.method(skill, '_fetch', async () => ({ ok: true, finalUrl: url, contentType: 'text/plain', encoding: 'utf8', body }));
  const write = t.mock.method(skill, '_writeToTempFile', async () => ({ outputFileName: 'notes.txt' }));
  assert.equal((await skill.http_get({ url })).outputFileName, 'notes.txt');
  assert.deepEqual(write.mock.calls[0].arguments.slice(0, 4), ['notes.txt', 'text/plain', 'utf8', body]);
  agent.inlineToolMaxSize = 2_000;
  assert.equal((await skill.http_get({ url })).body, body);
  assert.equal(write.mock.callCount(), 1);
});
