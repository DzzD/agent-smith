import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { WebChatInput } from '../src/inputs/WebChatInput.js';
import { WebChatSkill } from '../src/skills/ext/WebChatSkill.js';

test('WebChat skill documents language hints for HTML code blocks without Markdown', () =>
{
  const skill = new WebChatSkill({ webChatClient: {} });
  assert.match(skill.usage, /<pre><code class="language-python">/);
  assert.match(skill.usage, /detect it automatically/);
  assert.match(skill.usage, /Never wrap code with backticks/);
});

test('WebChat skill uploads an image from the calling stream', async (testContext) =>
{
  const data = Buffer.from('avatar-image');
  const setProfileAvatar = testContext.mock.fn(async () => ({ avatarUrl: '/api/users/agent/avatar' }));
  const getFile = testContext.mock.fn(async () => ({ mimeType: 'image/png', data }));
  const skill = new WebChatSkill({ webChatClient: { setProfileAvatar } });
  skill.agent = { skills: new Map([['TempFileManagerSkill', { _getFile: getFile }]]) };
  const context = { streamId: 'source' };
  assert.deepEqual(await skill.set_webchat_avatar({ tempFileName: 'avatar.png' }, context), {
    ok: true, avatarUrl: '/api/users/agent/avatar',
  });
  assert.deepEqual(getFile.mock.calls[0].arguments, ['avatar.png', 'source', true, context]);
  assert.deepEqual(setProfileAvatar.mock.calls[0].arguments, [data]);
});

test('WebChat sends attachments and HTML references from the calling stream to the requested recipient', async (contextTest) =>
{
  const sendMessage = contextTest.mock.fn(async () => ({ messageId: 'sent' }));
  const skill = new WebChatSkill({ webChatClient: { sendMessage } });
  const context = { streamId: 'agent-smith', agentInput: { source: 'webchat' } };
  const streamId = 'agents-hub';
  const imageName = 'images/report.jpg';
  const frameName = 'report.html';
  const html = `<img src="file://${imageName}">`;
  const image = Buffer.from('source bytes');
  const _getFile = contextTest.mock.fn(async (name, sourceStreamId) =>
  {
    if (name === frameName) return { mimeType: 'text/html', data: Buffer.from(html) };
    assert.equal(name, imageName);
    const data = sourceStreamId === context.streamId ? image : Buffer.from('destination bytes');
    return { mimeType: 'image/jpeg', data };
  });
  const agent = new Agent();
  const input = new WebChatInput({ webChatClient: { userId: 'smith', markMessageRead: async () => {} } });
  agent.registerInput(input);
  skill.agent = agent;
  const push = contextTest.mock.fn(async event => ({ ...event, streamUuid: 'destination' }));
  agent.eventManager = { push };
  const appendBuffer = contextTest.mock.fn(async () => {});
  agent.skills.set('TempFileManagerSkill', {
    _getFile, appendBuffer, attachFilesToEvent: async () => {}, temp_file_remove: async () => {},
    temp_file_create: async () => {}, temp_file_insert: async () => {},
  });
  const observe = contextTest.mock.method(agent.triggerManager, 'observe', async () => {});
  const wake = contextTest.mock.method(agent, 'onInput', () => {});

  await skill.send_webchat_message({ streamId, format: 'text', message: 'Report', files: [{ tempFileName: imageName }] }, context);
  await skill.send_webchat_message({ streamId, format: 'html', message: html, files: [{ tempFileName: frameName }] }, context);
  await skill.send_webchat_message({ streamId, format: 'miniframe', message: html }, context);
  await skill.send_webchat_miniframe_file({ streamId, tempFileName: frameName, attachSourceFile: true }, context);

  assert.equal(sendMessage.mock.calls.length, 4);
  assert.equal(push.mock.calls.length, 0);
  assert.equal(wake.mock.calls.length, 0);
  for (const [index, { arguments: [recipient, message, , parentMessageId, files, metadata] }] of sendMessage.mock.calls.entries())
  {
    await input.onMessage({ streamId: recipient, userId: 'smith', messageId: `echo-${index}`, message, parentMessageId, files, metadata });
  }
  const events = push.mock.calls.map(({ arguments: [event] }) => event);
  assert.deepEqual(events.map(event => event.type), Array(4).fill('output_message'));
  assert.equal(observe.mock.calls.length, 0);
  assert.equal(wake.mock.calls.length, 0);
  const [received] = push.mock.calls[0].arguments;
  assert.equal(received.type, 'output_message');
  assert.equal(received.data, 'Report');
  assert.equal(received.streamId, streamId);
  assert.equal(received.senderId, 'smith');
  assert.deepEqual(received.metadata.origin, { source: 'webchat', streamId: context.streamId });
  const eventManager = agent.createEventManager();
  const [promptMessage, legacyPromptMessage, regularPromptMessage] = eventManager.buildEventsPrompt([
    received,
    { ...received, type: 'input_message', senderId: 'assistant', metadata: { origin: { source: 'calendar', streamId: 'scheduled&report' } } },
    { ...received, type: 'input_message', metadata: undefined },
  ]);
  assert.equal(promptMessage.role, 'assistant');
  assert.match(promptMessage.content, /<previously_sent_message/);
  assert.match(promptMessage.content, /<attachment name="report\.jpg" tempFileName="[^"]+"/);
  assert.match(promptMessage.content, /originChannel="webchat" originStreamId="agent-smith"/);
  assert.equal(legacyPromptMessage.role, 'user');
  assert.match(legacyPromptMessage.content, /originChannel="calendar" originStreamId="scheduled&amp;report"/);
  assert.doesNotMatch(regularPromptMessage.content, /originChannel=|originStreamId=/);
  const [localFile] = received.attachments;
  const [storedFile, storageContext] = appendBuffer.mock.calls[0].arguments;
  assert.equal(localFile.tempFileName, storedFile.tempFileName);
  assert.deepEqual(storedFile.data, image);
  assert.deepEqual(storageContext, { agentInput: input, streamId });
  for (const { arguments: [recipient, , , , attachments, metadata] } of sendMessage.mock.calls)
  {
    assert.equal(recipient, streamId);
    assert.deepEqual(metadata, { origin: { source: 'webchat', streamId: context.streamId } });
    assert.equal(attachments.find(file => file.tempFileName === imageName)?.dataBase64, image.toString('base64'));
  }
  assert.match(sendMessage.mock.calls[1].arguments[1], /src="data:image\/jpeg;base64,/);
  for (const { arguments: [, sourceStreamId, allowGlobalFallback, fileContext] } of _getFile.mock.calls)
  {
    assert.equal(sourceStreamId, context.streamId);
    assert.equal(allowGlobalFallback, true);
    assert.equal(fileContext, context);
  }
  await skill.send_webchat_message({ streamId: context.streamId, format: 'text', message: 'Local' }, context);
  const [, , , , , metadata] = sendMessage.mock.calls.at(-1).arguments;
  const echo = { streamId: context.streamId, userId: 'smith', messageId: 'local', message: 'Local', metadata };
  await input.onMessage(echo);
  await input.onMessage(echo);
  assert.equal(push.mock.calls.length, events.length + 1);
  const [localEvent] = push.mock.calls.at(-1).arguments;
  assert.equal(localEvent.type, 'output_message');
  assert.equal(localEvent.data, 'Local');
  assert.deepEqual(localEvent.metadata, { ...metadata, memoryOnly: true });

  sendMessage.mock.mockImplementation(async () =>
  {
    throw new Error('WebChat rejected the message');
  });
  await assert.rejects(skill.send_webchat_message({ streamId, format: 'text', message: 'Rejected' }, context), /WebChat rejected/);
  assert.equal(push.mock.calls.length, events.length + 1);
  assert.equal(wake.mock.calls.length, 0);
  push.mock.mockImplementation(async () => null);
  await input.onMessage({ ...echo, streamId, messageId: 'not-persisted' });
  assert.equal(wake.mock.calls.length, 0);

  push.mock.mockImplementation(async event => ({ ...event, streamUuid: 'destination' }));
  await input.onMessage({ ...echo, streamId, userId: 'other-agent', messageId: 'external' });
  assert.equal(push.mock.calls.at(-1).arguments[0].type, 'input_message');
  assert.deepEqual(wake.mock.calls.map(call => call.arguments[0]), [{ agentInput: input, streamId }]);
});