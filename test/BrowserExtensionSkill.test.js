import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentEventManager } from '../src/AgentEventManager.js';
import { BrowserExtensionSkill } from '../src/skills/ext/BrowserExtensionSkill.js';

test('builds model tool schemas for browser extension tools without arguments', () =>
{
  const streamId = 'browser-extension-stream';
  const browserExtensionInput = { hasStream: (id) => id === streamId };
  const agent = new Agent();
  agent.registerSkill(new BrowserExtensionSkill({ browserExtensionInput }));

  const tools = agent.buildModelTools(new Set(), streamId);
  for (const name of ['browser_extension_get_shared_tab', 'browser_extension_take_screenshot', 'browser_extension_inspect_dom'])
  {
    const tool = tools.find(({ function: fn }) => fn.name === name);
    assert.deepEqual(tool?.function.parameters.required, [], name);
  }
});

test('includes browser extension reply instructions in the skill prompt', () =>
{
  const browserExtensionInput = { hasStream: (streamId) => streamId === 'browser-extension-stream' };
  const skill = new BrowserExtensionSkill({ browserExtensionInput });

  assert.match(skill.developerPrompt, /Use this tool to deliver user-facing replies/);
  assert.match(skill.developerPrompt, /Never use Markdown/);
  assert.match(skill.buildSkillNode({ streamId: 'browser-extension-stream' }), /Prefer clickable links inside the message with format html/);
});

test('keeps reply formatting in the current browser extension stream and requires a destination elsewhere', async () =>
{
  const streamId = 'browser-extension-stream';
  const replies = [];
  const browserExtensionInput = {
    hasStream: (id) => id === streamId,
    answer: async (...reply) => replies.push(reply),
  };
  const skill = new BrowserExtensionSkill({ browserExtensionInput });
  const args = { message: 'Bonjour' };

  await assert.rejects(
    skill.execute('send_browser_extension_message', args, { streamId, agentInput: {} }),
    /Provide a destination streamId/,
  );
  await assert.rejects(
    skill.execute('send_browser_extension_message', { ...args, url: 'None' }, { streamId, agentInput: browserExtensionInput }),
    /Invalid parameter "url".*Retry without this parameter/,
  );
  await skill.execute('send_browser_extension_message', args, { streamId, agentInput: browserExtensionInput });
  const linkedMessage = '<p><a href="https://example.com/">En savoir plus</a></p>';
  await skill.execute('send_browser_extension_message', { message: linkedMessage, format: 'html' }, {
    streamId, agentInput: browserExtensionInput,
  });
  await skill.execute('send_browser_extension_message', { ...args, url: 'https://example.com' }, { streamId, agentInput: browserExtensionInput });
  const formatted = 'Voici les actualités<br><b>Grève</b><br>';
  await skill.execute('send_browser_extension_message', { ...args, message: formatted }, { streamId, agentInput: browserExtensionInput });
  await skill.execute('send_browser_extension_message', { ...args, message: formatted, format: 'text' }, { streamId, agentInput: browserExtensionInput });
  const table = '<table><tr><th>Titre</th><td>Valeur</td></tr></table>';
  await skill.execute('send_browser_extension_message', { ...args, message: table }, { streamId, agentInput: browserExtensionInput });

  assert.deepEqual(replies, [
    [streamId, 'Bonjour', null, 'text'],
    [streamId, linkedMessage, null, 'html'],
    [streamId, 'Bonjour', 'https://example.com/', 'text'],
    [streamId, formatted, null, 'html'],
    [streamId, formatted, null, 'text'],
    [streamId, table, null, 'html'],
  ]);
});

test('exposes shared browser sessions from Matrix without exposing chat-bound control', async () =>
{
  const streamId = 'browser-extension-chat';
  const sent = [];
  const streams = [{ streamId, label: 'Browser chat' }];
  const browserExtensionInput = {
    hasStream: () => false,
    listBrowserSessions: () => [{ browserId: 'shared-browser', login: 'owner' }],
    async runBrowserSessionAction(browserId, type, params)
    {
      assert.deepEqual([browserId, type, params], ['shared-browser', 'list-tabs', {}]);
      return { tabs: [{ tabId: 12 }] };
    },
    listStreams: async (id) => { assert.equal(id, undefined); return streams; },
    sendMessage: async (...args) => sent.push(args),
  };
  const agent = new Agent();
  const skill = new BrowserExtensionSkill({ browserExtensionInput });
  agent.registerSkill(skill);
  const context = { streamId: 'matrix-room', agentInput: { source: 'matrix' } };
  const tools = agent.buildModelTools(new Set(), context.streamId).map(({ function: fn }) => fn.name);
  assert.deepEqual(tools.filter(name => name.startsWith('browser_') || name === 'send_browser_extension_message'), [
    'browser_extension_list_streams', 'browser_extension_list_stream_users', 'send_browser_extension_message',
    'browser_list', 'browser_list_tabs', 'browser_open_window', 'browser_inspect', 'browser_click', 'browser_execute_javascript',
  ]);
  assert.deepEqual(await skill.execute('browser_list', {}, context), { browsers: [{ browserId: 'shared-browser', login: 'owner' }] });
  assert.deepEqual(await skill.execute('browser_list_tabs', { browserId: 'shared-browser' }, context), { tabs: [{ tabId: 12 }] });
  assert.deepEqual(await skill.execute('browser_extension_list_streams', {}, context), { streams });
  assert.deepEqual(await skill.execute('send_browser_extension_message', { streamId, message: 'Bonjour', url: null }, context), { success: true });
  assert.deepEqual(sent, [[streamId, 'Bonjour', null, 'text', [], context]]);
});

test('inspects the whole page by default and gives actionable errors for bad selectors', async () =>
{
  const actions = [];
  const text = 'Title\nContent';
  const browserExtensionInput = {
    hasStream: id => id === 'browser-extension-stream',
    async runBrowserAction(streamId, type, params)
    {
      actions.push({ streamId, type, params });
      if (params.selector === '[') throw new Error('Invalid CSS selector.');
      if (params.selector === '#missing') return { found: false };
      return { found: true, text, start: 0, totalLength: text.length, headings: [], links: [], controls: [] };
    },
  };
  const skill = new BrowserExtensionSkill({ browserExtensionInput });
  const agent = new Agent({ readingToolMaxSize: 9_000 });
  agent.registerSkill(skill);
  const tool = 'browser_extension_inspect_dom';
  const context = { streamId: 'browser-extension-stream', agentInput: browserExtensionInput };
  await assert.rejects(skill.execute(tool, {}, { ...context, agentInput: {} }), /requires a current browser extension request/);
  await assert.rejects(skill.execute(tool, { selector: 'None' }, context), /Invalid parameter "selector".*Retry without this parameter/);
  await assert.rejects(skill.execute(tool, { start: 10, end: 9 }, context), /Invalid parameter "end".*Retry without this parameter/);
  assert.deepEqual(actions, []);
  const result = await skill.execute(tool, {}, context);
  assert.deepEqual(await skill.execute(tool, { selector: null, end: null }, context), result);
  assert.deepEqual(actions, Array(2).fill({
    streamId: context.streamId, type: 'inspect-dom', params: { selector: null, start: 0, end: 9_000 },
  }));
  assert.equal(result.text, text);
  assert.equal(result.characterCount, text.length);
  assert.equal(result.lineCount, 2);
  assert.equal(result.totalLength, text.length);
  assert.equal(result.nextStart, null);
  for (const selector of ['[', '#missing'])
  {
    await assert.rejects(skill.execute(tool, { selector }, context), /Invalid parameter "selector".*Retry without this parameter/);
  }
});

test('keeps bounded DOM results inline and paginates from the actual end of the excerpt', async () =>
{
  const text = 'x'.repeat(8000) + '\u0001'.repeat(3999) + '\0';
  const totalLength = text.length;
  const controls = Array.from({ length: 20 }, (_, index) => ({ selector: '#a'.repeat(490) + index, label: 'x'.repeat(120) }));
  const browserExtensionInput = {
    hasStream: () => true,
    async runBrowserAction(streamId, type, { start, end })
    {
      return { found: true, text: text.slice(start, end), start, end, totalLength, headings: [], links: [], controls };
    },
  };
  const skill = new BrowserExtensionSkill({ browserExtensionInput });
  const agent = new Agent({ maxContextSize: 125_000, readingToolMaxSize: '2%', eventMaxSize: 8_500 });
  agent.registerSkill(skill);
  const tool = 'browser_extension_inspect_dom';
  const context = { streamId: 'browser-extension-stream', agentInput: browserExtensionInput, callId: 'inspect', calledToolName: tool };
  const first = await skill.execute(tool, { end: totalLength }, context);
  assert.ok(first.characterCount > 6_000 && first.characterCount < totalLength);
  assert.equal(first.nextStart, first.characterCount);
  assert.equal(first.truncated, true);
  assert.equal(first.metadataTruncated, true);
  assert.ok(first.controls.length < controls.length);
  assert.deepEqual(first.controls, controls.slice(0, first.controls.length));
  const second = await skill.execute(tool, { start: first.nextStart }, context);
  assert.ok(second.characterCount > 0 && second.nextStart < totalLength);
  assert.equal(second.nextStart, first.nextStart + second.characterCount);
  assert.equal(second.text, text.slice(first.nextStart, second.nextStart));
  assert.equal(second.totalLength, totalLength);
  for (const result of [first, second])
  {
    assert.ok(AgentEventManager.formatResult(result, 0).length <= agent.readingToolMaxSize);
    assert.ok(AgentEventManager.measureEvent(AgentEventManager.prepareEvent({
      type: 'tool_result', streamId: context.streamId, senderId: 'assistant', senderName: agent.name, dataType: 'json', prompt: '',
      data: { call_id: context.callId, name: tool, result, durationMs: 0 },
    })) <= agent.eventMaxSize);
  }
  const last = await skill.execute(tool, { start: totalLength - 1 }, context);
  assert.equal(last.text, '\uFFFD');
  assert.equal(last.characterCount, 1);
  assert.equal(last.nextStart, null);
});

test('sends exact JavaScript only through the current browser extension stream', async () =>
{
  const streamId = 'browser-extension-stream';
  const actions = [];
  const browserExtensionInput = {
    hasStream: (id) => id === streamId,
    runBrowserAction: async (...action) =>
    {
      actions.push(action);
      return { value: 'Example' };
    },
  };
  const skill = new BrowserExtensionSkill({ browserExtensionInput });
  const tool = 'browser_extension_execute_javascript';
  const code = 'const title = document.title;\n  title;';
  const context = { streamId, agentInput: browserExtensionInput };

  await assert.rejects(skill.execute(tool, { code }, { ...context, agentInput: {} }), /requires a current browser extension request/);
  await assert.rejects(skill.execute(tool, { code: ' ' }, context), /non-empty string/);
  await assert.rejects(skill.execute(tool, { code: 'a'.repeat(8001) }, context), /1 to 8000 characters/);
  assert.deepEqual(await skill.execute(tool, { code }, context), { value: 'Example' });
  assert.deepEqual(actions, [[streamId, 'execute-javascript', { code }]]);
});

test('shares screenshots from a cropped viewport as reply attachments', async () =>
{
  const streamId = 'browser-extension-stream';
  const data = Buffer.from('89504e470d0a1a0a', 'hex');
  const region = { x: 10, y: 25, width: 120, height: 80 };
  const actions = [];
  const replies = [];
  const files = new Map();
  const browserExtensionInput = {
    hasStream: id => id === streamId,
    runBrowserAction: async (...action) =>
    {
      actions.push(action);
      return { image: 'data:image/png;base64,' + data.toString('base64') };
    },
    answer: async (...reply) => replies.push(reply),
  };
  const skill = new BrowserExtensionSkill({ browserExtensionInput });
  const agent = new Agent();
  agent.registerSkill(skill);
  agent.skills.set('TempFileManagerSkill', {
    temp_file_create: async ({ tempFileName }) => files.set(tempFileName, null),
    appendBuffer: async ({ tempFileName, data }) => files.set(tempFileName, data),
  });
  const context = { streamId, agentInput: browserExtensionInput };
  await assert.rejects(skill.execute('browser_extension_take_screenshot', { region: { ...region, width: 0 } }, context));
  const { tempFileName } = await skill.execute('browser_extension_take_screenshot', { region }, context);
  assert.deepEqual(actions, [[streamId, 'screenshot', { region }]]);
  assert.deepEqual(files.get(tempFileName), data);
  await skill.execute('send_browser_extension_message', { message: null, url: null, attachments: [tempFileName] }, context);
  assert.deepEqual(replies, [[streamId, '', null, 'text', [tempFileName]]]);
});
