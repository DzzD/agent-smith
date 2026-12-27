import { randomUUID } from 'node:crypto';
import { AgentInput } from '../AgentInput.js';
import { AgentUtils } from '../AgentUtils.js';
import { DbQueryAgentEmailEvents } from '../app/db/queries/DbQueryAgentEmailEvents.js';

const pollInterval = 10_000;

export class EmailInput extends AgentInput
{
  #running = false;
  #timer;
  #work;
  #cursor;
  #available = false;
  #streamTopics = new Map();

  constructor({ emailClient })
  {
    super({ source: 'email' });
    this.emailClient = emailClient;
  }

  async start()
  {
    if (this.#running) return;
    this.#running = true;
    this.#poll();
  }

  async stop()
  {
    this.#running = false;
    this.#available = false;
    clearTimeout(this.#timer);
    await this.#work;
  }

  #poll()
  {
    this.#work = this.#receive();
  }

  async #receive()
  {
    let stage = 'configuration';
    try
    {
      const config = await this.emailClient.refreshSettings();
      if (!config || !this.#running)
      {
        this.#available = false;
        return;
      }
      stage = 'SMTP verification';
      await this.emailClient.verifySmtp(config);
      if (!this.#running) return;
      stage = 'IMAP receive';
      this.#cursor = await this.emailClient.receive(config, this.#cursor, async (message, currentConfig) =>
      {
        if (!this.#running) return;
        this.#available = true;
        await this.handleMessage(message, currentConfig);
      });
      this.#available = this.#running;
    }
    catch (error)
    {
      this.#available = false;
      console.warn(`[EmailInput] Mailbox unavailable (${stage}); retrying in 10 seconds.`, error.code ?? error.name);
    }
    finally
    {
      if (this.#running) this.#timer = setTimeout(() => this.#poll(), pollInterval);
    }
  }

  isAvailable()
  {
    return this.#available;
  }

  async getStreamUsers()
  {
    const config = await this.emailClient.refreshSettings();
    if (!config?.contacts) return [];
    return [...config.contacts].map(([userId, name]) => ({ userId, name }));
  }

  async findMessageStream(message)
  {
    const { agentUuid } = this.agent.eventManager;
    return await DbQueryAgentEmailEvents.findStreamByMailRef(agentUuid, message.mailboxId, message.mailRef)
      ?? await DbQueryAgentEmailEvents.findStreamId(agentUuid, message.mailboxId, [message.messageId].filter(Boolean));
  }

  async findParentStream(message)
  {
    const { agentUuid } = this.agent.eventManager;
    const candidates = [...new Set([message.inReplyTo, ...message.references.toReversed()].filter(Boolean))];
    return await DbQueryAgentEmailEvents.findStreamId(agentUuid, message.mailboxId, candidates);
  }

  async getStreamTopic(streamId)
  {
    const knownTopic = this.#streamTopics.get(streamId);
    if (knownTopic) return knownTopic;

    const events = await this.agent.eventManager.getEvents(this.source, streamId, { limit: 20 });
    for (const event of events.toReversed())
    {
      const subject = event.metadata?.email?.subject
        ?? (typeof event.data === 'string' ? /^Subject: ([^\n]*)/.exec(event.data)?.[1] : null);
      if (typeof subject === 'string' && subject.trim())
      {
        const topic = subject.trim();
        this.#streamTopics.set(streamId, topic);
        return topic;
      }
    }
    return null;
  }

  async handleMessage(message, config)
  {
    const { from, fromName, autoSubmitted, text, subject, messageId, inReplyTo, timestamp } = message;
    if (!this.emailClient.isAllowed(from, config) || from.toLowerCase() === config.address.toLowerCase()
      || (autoSubmitted && autoSubmitted.toLowerCase() !== 'no')) return;
    const { agentUuid } = this.agent.eventManager;
    if (await DbQueryAgentEmailEvents.findStreamByMailRef(agentUuid, message.mailboxId, message.mailRef)) return;

    const streamId = await this.findParentStream(message) ?? randomUUID();
    const context = { agentInput: this, streamId };
    this.#streamTopics.set(streamId, typeof subject === 'string' && subject.trim() ? subject.trim() : null);
    const attachments = await this.storeAttachments(message, context);
    const event = await this.pushEvent({ type: 'input_message', streamId, timestamp, senderId: from.toLowerCase(),
      senderName: config.contacts?.get(from.toLowerCase()) ?? fromName ?? from, dataType: 'text',
      messageId, parentMessageId: inReplyTo, data: `Subject: ${subject}\n\n${text}`.replaceAll('\0', ''), attachments,
      metadata: { email: { mailboxId: message.mailboxId, mailRef: message.mailRef, messageId, subject } } });
    if (event?.type === 'input_message') this.agent.onInput({ agentInput: this, streamId });
  }

  async storeAttachments(message, context)
  {
    const tempFileManager = this.agent.skills.get('TempFileManagerSkill');
    const attachments = [];

    for (const { filename, contentType: mimeType, content } of message.attachments)
    {
      const extension = AgentUtils.getExtensionFromMimeType(mimeType, 'file');
      const fileName = AgentUtils.sanitizePathSegment(filename, 'attachment');
      const identifier = randomUUID();
      const tempFileName = AgentUtils.buildTempAttachmentPath({ source: this.source, streamId: context.streamId,
        messageId: identifier, fileName, extension });
      await tempFileManager.temp_file_create({ tempFileName, mimeType }, context);
      await tempFileManager.appendBuffer({ tempFileName, data: content }, context);
      attachments.push({ tempFileName, name: fileName, mimeType, size: content.length, storedInTempFile: true });
    }

    return attachments;
  }
}