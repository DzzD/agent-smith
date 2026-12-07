import assert from 'node:assert/strict';
import test from 'node:test';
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
  skill.agent = { skills: new Map([['TempFileManagerSkill', { _getFile }]]) };

  await skill.send_webchat_message({ streamId, format: 'text', message: 'Report', files: [{ tempFileName: imageName }] }, context);
  await skill.send_webchat_message({ streamId, format: 'html', message: html, files: [{ tempFileName: frameName }] }, context);
  await skill.send_webchat_message({ streamId, format: 'miniframe', message: html }, context);
  await skill.send_webchat_miniframe_file({ streamId, tempFileName: frameName, attachSourceFile: true }, context);

  assert.equal(sendMessage.mock.calls.length, 4);
  for (const { arguments: [recipient, , , , attachments] } of sendMessage.mock.calls)
  {
    assert.equal(recipient, streamId);
    assert.equal(attachments.find(file => file.tempFileName === imageName)?.dataBase64, image.toString('base64'));
  }
  assert.match(sendMessage.mock.calls[1].arguments[1], /src="data:image\/jpeg;base64,/);
  for (const { arguments: [, sourceStreamId, allowGlobalFallback, fileContext] } of _getFile.mock.calls)
  {
    assert.equal(sourceStreamId, context.streamId);
    assert.equal(allowGlobalFallback, true);
    assert.equal(fileContext, context);
  }
});