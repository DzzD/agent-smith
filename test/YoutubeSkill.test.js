import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { TempFileManagerSkill } from '../src/skills/core/TempFileManagerSkill.js';
import { HttpSkill } from '../src/skills/ext/HttpSkill.js';
import { YoutubeSkill } from '../src/skills/ext/YoutubeSkill.js';

test('requests native captions and preserves the complete timestamped result and fallback language', async (t) =>
{
  const transcript = {
    content: [{ text: 'First', offset: 0, duration: 1250, lang: 'en' }, { text: 'Last', offset: 1250, duration: 900, lang: 'en' }],
    lang: 'en', availableLangs: ['en', 'de'],
  };
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(transcript));
  const skill = new YoutubeSkill({ apiKey: 'test-key', url: 'https://youtube-api.example.invalid/v1/' });
  const httpSkill = new HttpSkill();
  skill.agent = { skills: new Map([[httpSkill.name, httpSkill]]) };
  const get = t.mock.method(httpSkill, 'get');
  assert.deepEqual(await skill.execute('youtube_get_transcript', { url: 'https://youtu.be/dQw4w9WgXcQ?t=50', lang: 'fr' }), transcript);
  assert.equal(get.mock.callCount(), 1);
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  const endpoint = new URL(url);
  assert.equal(endpoint.origin + endpoint.pathname, 'https://youtube-api.example.invalid/v1/transcript');
  assert.deepEqual(Object.fromEntries(endpoint.searchParams), {
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', mode: 'native', text: 'false', lang: 'fr',
  });
  assert.equal(options.method, 'GET');
  assert.equal(options.headers['x-api-key'], 'test-key');
  assert.equal(options.redirect, 'error');
});

test('rejects invalid video URLs and missing configuration without making an HTTP request', async (t) =>
{
  const request = t.mock.method(globalThis, 'fetch');
  const skill = new YoutubeSkill({ apiKey: 'test-key' });
  const urls = ['not a URL', 'https://www.youtube.com/playlist?list=example', 'https://youtube.com.example/watch?v=dQw4w9WgXcQ'];
  for (const url of urls)
  {
    await assert.rejects(skill.execute('youtube_get_transcript', { url }), /Invalid parameter "url"/);
  }
  const args = { url: 'https://youtu.be/dQw4w9WgXcQ' };
  await assert.rejects(new YoutubeSkill().execute('youtube_get_transcript', args), /requires a Supadata API key/);
  await assert.rejects(skill.execute('youtube_get_transcript', args), /HttpSkill must be registered/);
  assert.equal(request.mock.callCount(), 0);
});

test('reports Supadata errors without retrying or triggering transcription', async (t) =>
{
  const cases = [
    [206, /No existing YouTube captions/], [429, /rate limit or credit quota exceeded/],
    [500, /HTTP 500/], [202, /unexpectedly queued/],
  ];
  const skill = new YoutubeSkill({ apiKey: 'test-key' });
  const httpSkill = new HttpSkill();
  skill.agent = { skills: new Map([[httpSkill.name, httpSkill]]) };
  const statuses = cases.map(([status]) => status);
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: statuses.shift() }));
  const args = { url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ' };
  for (const [index, [, message]] of cases.entries())
  {
    await assert.rejects(skill.execute('youtube_get_transcript', args), message);
    assert.equal(request.mock.callCount(), index + 1);
    const endpoint = new URL(request.mock.calls[index].arguments[0]);
    assert.equal(endpoint.searchParams.get('mode'), 'native');
    assert.equal(endpoint.searchParams.has('lang'), false);
  }
});

test('the lazy dispatcher stores the complete oversized transcript in a temporary JSON file', async (t) =>
{
  const transcript = {
    content: Array.from({ length: 500 }, (_, index) => ({ text: `Line ${index}`, offset: index * 1000, duration: 1000, lang: 'en' })),
    lang: 'en', availableLangs: ['en'],
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json(transcript));
  const agent = new Agent({ inlineToolMaxSize: 1000 });
  const skill = new YoutubeSkill({ apiKey: 'test-key' });
  const files = new TempFileManagerSkill();
  agent.registerSkill(files);
  agent.registerSkill(new HttpSkill(), { loadOnDemand: true });
  agent.registerSkill(skill, { loadOnDemand: true });
  t.mock.method(files, 'temp_file_remove', async () => {});
  t.mock.method(files, 'temp_file_create', async () => {});
  const append = t.mock.method(files, 'appendBuffer', async () => {});
  const events = [];
  const input = { source: 'webchat', startSubTask: async () => {}, endSubTask: async () => {}, pushEvent: async event => events.push(event) };
  const args = { toolName: 'youtube_get_transcript', arguments: { url: 'https://youtu.be/dQw4w9WgXcQ' } };
  const toolCalls = [{ call_id: 'youtube', name: 'agent_skill_tool_call', arguments: JSON.stringify(args) }];
  const taskState = { errorCountsByTool: new Map(), totalErrorCount: 0, loadedSkillNames: new Set([skill.name]) };
  await agent.executeToolCalls(input, 'room', toolCalls, taskState);
  assert.equal(append.mock.callCount(), 1);
  const [{ tempFileName, data }, context] = append.mock.calls[0].arguments;
  assert.equal(context.streamId, 'room');
  assert.deepEqual(JSON.parse(data.toString('utf8')), transcript);
  const result = events.find(event => event.type === 'tool_result').data.result;
  assert.equal(result.storedInTempFile, true);
  assert.equal(result.tempFileName, tempFileName);
  assert.ok(!JSON.stringify(events).includes('test-key'));
});
