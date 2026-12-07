import assert from 'node:assert/strict';
import test from 'node:test';
import { Agent } from '../src/Agent.js';
import { AgentInput } from '../src/AgentInput.js';
import { WebChatSkill } from '../src/skills/ext/WebChatSkill.js';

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
  const input = new AgentInput({ source: 'webchat' });
  agent.registerInput(input);
  skill.agent = agent;
  const push = contextTest.mock.fn(async event => ({ ...event, streamUuid: 'destination' }));
  agent.eventManager = { push };
  const createFile = contextTest.mock.fn(async () => {});
  agent.skills.set('TempFileManagerSkill', { _getFile, createFile, attachFilesToEvent: async () => {} });
  const observe = contextTest.mock.method(agent.triggerManager, 'observe', async () => {});
  const wake = contextTest.mock.method(agent, 'onInput', () => {});

  await skill.send_webchat_message({ streamId, format: 'text', message: 'Report', files: [{ tempFileName: imageName }] }, context);
  await skill.send_webchat_message({ streamId, format: 'html', message: html, files: [{ tempFileName: frameName }] }, context);
  await skill.send_webchat_message({ streamId, format: 'miniframe', message: html }, context);
  await skill.send_webchat_miniframe_file({ streamId, tempFileName: frameName, attachSourceFile: true }, context);

  assert.equal(sendMessage.mock.calls.length, 4);
  assert.equal(push.mock.calls.length, 4);
  assert.equal(observe.mock.calls.length, 4);
  assert.deepEqual(wake.mock.calls.map(call => call.arguments[0]), Array(4).fill({ agentInput: input, streamId }));
  const [received] = push.mock.calls[0].arguments;
  assert.equal(received.type, 'input_message');
  assert.equal(received.data, 'Report');
  assert.equal(received.streamId, streamId);
  const [localFile] = received.attachments;
  const [storedFile, storageContext] = createFile.mock.calls[0].arguments;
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
  assert.equal(sendMessage.mock.calls.at(-1).arguments.length, 5);

  sendMessage.mock.mockImplementation(async () =>
  {
    throw new Error('WebChat rejected the message');
  });
  await assert.rejects(skill.send_webchat_message({ streamId, format: 'text', message: 'Rejected' }, context), /WebChat rejected/);
  assert.equal(push.mock.calls.length, 4);
  assert.equal(wake.mock.calls.length, 4);
});