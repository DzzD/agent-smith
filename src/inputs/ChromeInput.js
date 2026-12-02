import { randomUUID } from 'node:crypto';
import { AgentInput } from '../AgentInput.js';
import { ChromeClient } from '../net/client/ChromeClient.js';

export class ChromeInput extends AgentInput
{
  #client;

  constructor(options)
  {
    super({ source: 'chrome' });
    this.#client = new ChromeClient(options);
  }

  async start()
  {
    await this.#client.start({
      agentUid: this.agent.agentUid,
      agentName: this.agent.name,
      resolveStream: (streamId, options) => this.agent.eventManager.resolveStream(this.source, streamId, options),
      publishMessage: (message) => this.#publishMessage(message),
      notifyInput: (streamId) => this.agent.onInput({ agentInput: this, streamId }),
      finishStream: (streamId) => this.removeStream(streamId),
    });
  }

  async stop()
  {
    await this.#client.stop();
  }

  async #publishMessage({ streamId, requestId, message, account, domEvent, files })
  {
    return this.#publishWithAttachments({
      type: 'input_message',
      streamId,
      senderId: domEvent ? 'chrome-event' : account.login,
      senderName: domEvent ? 'Événement Chrome' : account.fullName,
      ...(domEvent ? { metadata: { trigger: 'dom', watchId: domEvent.watchId } } : {}),
      channel: this.source,
      messageId: requestId,
      timestamp: Date.now(),
      dataType: 'text',
      data: message,
    }, files);
  }

  async startTask(streamId)
  {
    this.#client.startTask(streamId);
    await super.startTask(streamId);
  }

  async startSubTask(streamId, label, taskUid = '')
  {
    this.#client.startSubTask(streamId, label, taskUid);
    await super.startSubTask(streamId, label, taskUid);
  }

  async endSubTask(streamId, taskUid = '', status = 'success', cost = null)
  {
    this.#client.endSubTask(streamId, taskUid);
    await super.endSubTask(streamId, taskUid, status, cost);
  }

  async endTask(streamId, options)
  {
    this.#client.endTask(streamId, options);
  }

  async runBrowserAction(streamId, type, params = {})
  {
    return this.#client.runBrowserAction(streamId, type, params);
  }

  async answer(streamId, message, url, format, filenames = [])
  {
    await this.#client.sendReply(streamId, async (requestId) =>
    {
      if (!Array.isArray(filenames) || filenames.length > 8) throw new Error('Attach up to eight files.');
      const files = filenames.length ? await this.#loadReplyFiles(streamId, filenames) : [];
      const text = String(message).slice(0, 8000);
      const { sequence, attachments } = await this.#publishWithAttachments({
        type: 'output_message', streamId, senderId: 'assistant', senderName: this.agent?.name || 'assistant',
        parentMessageId: requestId, dataType: format, data: text, url, prompt: '',
      }, files);
      return { sequence, message: text, url, format, ...(attachments.length ? { attachments } : {}) };
    });
  }

  async #loadReplyFiles(streamId, filenames)
  {
    const manager = this.agent.skills.get('TempFileManagerSkill');
    if (!manager) throw new Error('Chrome attachments require TempFileManagerSkill.');
    const files = [];
    let totalBytes = 0;
    for (const name of filenames)
    {
      const file = await manager._getFile(name, streamId, false, { agentInput: this, streamId });
      if (!file.data) throw new Error(`The attachment has no stored data: ${name}`);
      totalBytes += file.data.length;
      if (file.data.length > ChromeClient.maxFileBytes || totalBytes > ChromeClient.maxAttachmentBytes)
      {
        throw new Error('Attachments are limited to 10 MiB per file and 20 MiB per message.');
      }
      files.push({
        ...file,
        name: file.name.startsWith('chrome/attachments/') && file.description ? file.description : file.name,
      });
    }
    return files;
  }

  async #publishWithAttachments(event, files)
  {
    if (!files.length)
    {
      const { sequence } = await this.pushEvent(event);
      return { sequence, attachments: [] };
    }
    const manager = this.agent.skills.get('TempFileManagerSkill');
    if (!manager) throw new Error('Chrome attachments require TempFileManagerSkill.');
    const context = { agentInput: this, streamId: event.streamId };
    const attachments = [];
    try
    {
      for (const file of files)
      {
        const name = file.name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200) || 'fichier';
        const extension = /\.[a-z0-9]{1,12}$/i.exec(name)?.[0] ?? '.bin';
        const tempFileName = `chrome/attachments/${randomUUID()}${extension}`;
        const mimeType = typeof file.mimeType === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(file.mimeType)
          ? file.mimeType.toLowerCase() : 'application/octet-stream';
        const stored = await manager.createFile({
          streamId: event.streamId, tempFileName, mimeType, description: name,
          permanent: false, data: file.data,
        }, context);
        attachments.push({ id: stored.uuid, name, mimeType, size: file.data.length, tempFileName, storedInTempFile: true });
      }
      const { sequence } = await this.pushEvent({ ...event, attachments });
      return { sequence, attachments };
    }
    catch (error)
    {
      await Promise.allSettled(attachments.map(({ tempFileName }) => manager.temp_file_remove({ tempFileName }, context)));
      throw error;
    }
  }
}
