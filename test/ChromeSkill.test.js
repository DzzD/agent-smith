import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { ChromeSkill } from '../src/skills/ext/ChromeSkill.js';

test('builds model tool schemas for Chrome tools without arguments', () =>
{
  const streamId = 'chrome-stream';
  const chromeInput = { hasStream: (id) => id === streamId };
  const agent = new Agent();
  agent.registerSkill(new ChromeSkill({ chromeInput }));

  const tools = agent.buildModelTools(new Set(), streamId);
  for (const name of ['chrome_get_shared_tab', 'chrome_take_screenshot'])
  {
    const tool = tools.find(({ function: fn }) => fn.name === name);
    assert.deepEqual(tool?.function.parameters.required, [], name);
  }
});

test('includes Chrome reply instructions in the skill prompt', () =>
{
  const chromeInput = { hasStream: (streamId) => streamId === 'chrome-stream' };
  const skill = new ChromeSkill({ chromeInput });

  assert.match(skill.developerPrompt, /Use this tool to deliver user-facing replies/);
  assert.match(skill.developerPrompt, /Never use Markdown/);
  assert.match(skill.buildSkillNode({ streamId: 'chrome-stream' }), /Set url to null/);
});

test('delivers replies only to the current Chrome stream', async () =>
{
  const streamId = 'chrome-stream';
  const replies = [];
  const chromeInput = {
    hasStream: (id) => id === streamId,
    answer: async (...reply) => replies.push(reply),
  };
  const skill = new ChromeSkill({ chromeInput });
  const args = { message: 'Bonjour', url: null };

  await assert.rejects(
    skill.execute('send_chrome_message', args, { streamId, agentInput: {} }),
    /requires a current Chrome request/,
  );
  await skill.execute('send_chrome_message', args, { streamId, agentInput: chromeInput });
  await skill.execute('send_chrome_message', { ...args, message: '<p><strong>Bonjour</strong></p>', format: 'html' }, {
    streamId, agentInput: chromeInput,
  });
  const formatted = 'Voici les actualités<br><b>Grève</b><br>';
  await skill.execute('send_chrome_message', { ...args, message: formatted }, { streamId, agentInput: chromeInput });
  await skill.execute('send_chrome_message', { ...args, message: formatted, format: 'text' }, { streamId, agentInput: chromeInput });
  const table = '<table><tr><th>Titre</th><td>Valeur</td></tr></table>';
  await skill.execute('send_chrome_message', { ...args, message: table }, { streamId, agentInput: chromeInput });

  assert.deepEqual(replies, [
    [streamId, 'Bonjour', null, 'text'],
    [streamId, '<p><strong>Bonjour</strong></p>', null, 'html'],
    [streamId, formatted, null, 'html'],
    [streamId, formatted, null, 'text'],
    [streamId, table, null, 'html'],
  ]);
});

test('sends exact JavaScript only through the current Chrome stream', async () =>
{
  const streamId = 'chrome-stream';
  const actions = [];
  const chromeInput = {
    hasStream: (id) => id === streamId,
    runBrowserAction: async (...action) =>
    {
      actions.push(action);
      return { value: 'Example' };
    },
  };
  const skill = new ChromeSkill({ chromeInput });
  const tool = 'chrome_execute_javascript';
  const code = 'const title = document.title;\n  title;';
  const context = { streamId, agentInput: chromeInput };

  await assert.rejects(skill.execute(tool, { code }, { ...context, agentInput: {} }), /requires a current Chrome request/);
  await assert.rejects(skill.execute(tool, { code: ' ' }, context), /non-empty string/);
  await assert.rejects(skill.execute(tool, { code: 'a'.repeat(8001) }, context), /1 to 8000 characters/);
  assert.deepEqual(await skill.execute(tool, { code }, context), { value: 'Example' });
  assert.deepEqual(actions, [[streamId, 'execute-javascript', { code }]]);
});

test('shares screenshots from a cropped viewport as reply attachments', async () =>
{
  const streamId = 'chrome-stream';
  const data = Buffer.from('89504e470d0a1a0a', 'hex');
  const region = { x: 10, y: 25, width: 120, height: 80 };
  const actions = [];
  const replies = [];
  const files = new Map();
  const chromeInput = {
    hasStream: id => id === streamId,
    runBrowserAction: async (...action) =>
    {
      actions.push(action);
      return { image: 'data:image/png;base64,' + data.toString('base64') };
    },
    answer: async (...reply) => replies.push(reply),
  };
  const skill = new ChromeSkill({ chromeInput });
  const agent = new Agent();
  agent.registerSkill(skill);
  agent.skills.set('TempFileManagerSkill', {
    temp_file_create: async ({ tempFileName }) => files.set(tempFileName, null),
    appendBuffer: async ({ tempFileName, data }) => files.set(tempFileName, data),
  });
  const context = { streamId, agentInput: chromeInput };
  await assert.rejects(skill.execute('chrome_take_screenshot', { region: { ...region, width: 0 } }, context));
  const { tempFileName } = await skill.execute('chrome_take_screenshot', { region }, context);
  assert.deepEqual(actions, [[streamId, 'screenshot', { region }]]);
  assert.deepEqual(files.get(tempFileName), data);
  await skill.execute('send_chrome_message', { message: null, url: null, attachments: [tempFileName] }, context);
  assert.deepEqual(replies, [[streamId, '', null, 'text', [tempFileName]]]);
});
