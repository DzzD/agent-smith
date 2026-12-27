import { randomUUID } from 'node:crypto';
import { AgentInput } from '../AgentInput.js';
import { AgentUtils } from '../AgentUtils.js';
import { BrowserExtensionClient } from '../net/client/BrowserExtensionClient.js';
import { BrowserExtensionServerComponent } from '../app/server/components/BrowserExtensionServerComponent.js';

export class BrowserExtensionInput extends AgentInput
{
  #client;
  #settings;
  #enabled = false;
  #running = false;
  #timer;

  constructor(options = {})
  {
    super({ source: 'browser_extension' });
    this.#client = new BrowserExtensionClient(options);
    this.#settings = options.settings;
  }

  createHttpService()
  {
    return new BrowserExtensionServerComponent(this.#client, this.#settings ? () => this.refreshSettings() : undefined);
  }

  async start()
  {
    if (!this.#settings) return this.#activate();
    this.#running = true;
    await this.refreshSettings();
    this.#timer = setInterval(() => this.refreshSettings().catch(error =>
      console.warn('[BrowserExtensionInput] Configuration refresh failed:', error.message)), 5000);
    this.#timer.unref();
  }

  async stop()
  {
    this.#running = false;
    clearInterval(this.#timer);
    this.#timer = null;
    this.#enabled = false;
    this.#client.stop();
  }

  isAvailable()
  {
    return !this.#settings || this.#enabled;
  }

  async refreshSettings()
  {
    const enabled = await this.#settings.browserExtensionEnabled === true;
    if (!this.#running) return false;
    if (enabled === this.#enabled) return enabled;
    if (enabled) this.#activate();
    else this.#client.stop();
    this.#enabled = enabled;
    return enabled;
  }

  #activate()
  {
    const agent = this.agent;
    this.#client.start({
      agentUid: this.agent.agentUid,
      get agentName() { return agent.name; },
      getAgentName: this.#settings ? async () => await this.#settings.agentName || agent.defaultName : undefined,
      publishMessage: (message) => this.#publishMessage(message),
      notifyInput: (streamId) => this.agent.onInput({ agentInput: this, streamId }),
      finishStream: (streamId) => this.removeStream(streamId),
    });
  }

  async #publishMessage({ streamId, requestId, message, account, domEvent, files })
  {
    return this.#publishWithAttachments({
      type: 'input_message',
      streamId,
      senderId: domEvent ? 'browser-extension-event' : account.login,
      senderName: domEvent ? 'Événement browser extension' : account.fullName,
      ...(domEvent ? { metadata: { trigger: 'dom', watchId: domEvent.watchId } } : {}),
      channel: this.source,
      messageId: requestId,
      timestamp: Date.now(),
      dataType: 'text',
      data: message,
    }, files);
  }

  async listStreams(streamId)
  {
    return await this.#client.listStreams(streamId);
  }

  async getStreamTopic(streamId)
  {
    const streams = await this.listStreams();
    return streams.find((stream) => stream.streamId === streamId)?.label ?? null;
  }

  async getStreamUsers(streamId)
  {
    return await this.#client.listStreamUsers(streamId);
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

  listBrowserSessions()
  {
    return this.#client.listBrowserSessions();
  }

  async runBrowserSessionAction(browserId, type, params)
  {
    return await this.#client.runBrowserSessionAction(browserId, type, params);
  }

  async answer(streamId, message, url = null, format = 'text', filenames = [])
  {
    await this.#client.sendReply(streamId, async (requestId) =>
    {
      const { reply } = await this.#publishReply(streamId, message, url, format, filenames, { agentInput: this, streamId }, requestId);
      return reply;
    });
  }

  async sendMessage(streamId, message, url, format, filenames, context)
  {
    await this.#client.sendMessage(streamId, () =>
      this.#publishReply(streamId, message, url, format, filenames, context, null));
  }

  async #publishReply(streamId, message, url, format, filenames, context, parentMessageId)
  {
    if (!Array.isArray(filenames) || filenames.length > 8) throw new Error('Attach up to eight files.');
    const files = filenames.length ? await this.#loadReplyFiles(filenames, context) : [];
    const text = String(message).slice(0, 8000);
    const origin = AgentUtils.getMessageOrigin(context, this.source, streamId);
    const { sequence, attachments, persistedEvent } = await this.#publishWithAttachments({
      type: 'output_message', streamId, senderId: 'assistant', senderName: this.agent?.name || 'assistant',
      ...(parentMessageId ? { parentMessageId } : {}),
      ...(origin ? { metadata: { origin } } : {}), dataType: format, data: text, url, prompt: '',
    }, files);
    const reply = { sequence, message: text, url, format, ...(attachments.length ? { attachments } : {}) };
    return { reply, persistedEvent };
  }

  async #loadReplyFiles(filenames, context)
  {
    const manager = this.agent.skills.get('TempFileManagerSkill');
    if (!manager) throw new Error('browser extension attachments require TempFileManagerSkill.');
    const files = [];
    let totalBytes = 0;
    for (const name of filenames)
    {
      const file = await manager._getFile(name, context.streamId, false, context);
      if (!file.data) throw new Error(`The attachment has no stored data: ${name}`);
      totalBytes += file.data.length;
      if (file.data.length > BrowserExtensionClient.maxFileBytes || totalBytes > BrowserExtensionClient.maxAttachmentBytes)
      {
        throw new Error('Attachments are limited to 10 MiB per file and 20 MiB per message.');
      }
      files.push({
        ...file,
        name: /^(?:browser_extension|chrome)\/attachments\//.test(file.name) && file.description ? file.description : file.name,
      });
    }
    return files;
  }

  async #publishWithAttachments(event, files)
  {
    const persist = (value) => value.type === 'output_message' && value.metadata?.origin
      ? this.recordCrossStreamOutput(value) : this.pushEvent(value);
    if (!files.length)
    {
      const persistedEvent = await persist(event);
      return { sequence: persistedEvent.sequence, attachments: [], persistedEvent };
    }
    const manager = this.agent.skills.get('TempFileManagerSkill');
    if (!manager) throw new Error('browser extension attachments require TempFileManagerSkill.');
    const context = { agentInput: this, streamId: event.streamId };
    const attachments = [];
    try
    {
      for (const file of files)
      {
        const name = file.name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200) || 'fichier';
        const extension = /\.[a-z0-9]{1,12}$/i.exec(name)?.[0] ?? '.bin';
        const tempFileName = `browser_extension/attachments/${randomUUID()}${extension}`;
        const mimeType = typeof file.mimeType === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(file.mimeType)
          ? file.mimeType.toLowerCase() : 'application/octet-stream';
        const stored = await manager.createFile({
          streamId: event.streamId, tempFileName, mimeType, description: name,
          permanent: false, data: file.data,
        }, context);
        attachments.push({ id: stored.uuid, name, mimeType, size: file.data.length, tempFileName, storedInTempFile: true });
      }
      const persistedEvent = await persist({ ...event, attachments });
      return { sequence: persistedEvent.sequence, attachments, persistedEvent };
    }
    catch (error)
    {
      await Promise.allSettled(attachments.map(({ tempFileName }) => manager.temp_file_remove({ tempFileName }, context)));
      throw error;
    }
  }
}
