/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import { AgentUtils } from '../AgentUtils.js';
import { AgentInput } from '../AgentInput.js';
import { AgentImage } from '../app/db/models/AgentImage.js';

export class MatrixInput extends AgentInput
{
  #messageHandler = message => this.onMessage(message).catch(error =>
  {
    console.error('[MatrixInput] Message enqueue error:', error);
  });

  constructor({ matrixClient })
  {
    super({ source: 'matrix' });
    this.matrixClient = matrixClient;
    this.messageQueues = new Map();
  }

  async start()
  {
    this.matrixClient.onMessage(this.#messageHandler);
    await this.matrixClient.connect({ getProfileAvatar: async () =>
    {
      const agentUuid = this.agent?.eventManager?.agentUuid;
      if (agentUuid) return await new AgentImage().find(agentUuid, 'avatar');
    } });
  }

  async stop()
  {
    await this.matrixClient.stop();
  }

  isAvailable()
  {
    return !this.matrixClient.settings || Boolean(this.matrixClient.client);
  }

  async startTask(streamId)
  {
    await this.matrixClient.sendTypingStart(streamId);
  }

  async endTask(streamId)
  {
    await this.matrixClient.sendTypingStop(streamId);
  }

  async getStreamUsers(streamId)
  {
    const [users, ownUserId] = await Promise.all([this.matrixClient.listRoomUsers(streamId), this.matrixClient.getUserId()]);
    return users.filter(({ userId }) => userId !== ownUserId);
  }

  async getStreamTopic(streamId)
  {
    const streams = await this.matrixClient.listStreams();
    return streams.find((stream) => stream.streamId === streamId)?.label ?? null;
  }

  async onMessage(message)
  {
    const roomId = message.roomId;
    let roomQueue = this.messageQueues.get(roomId);

    if (!roomQueue)
    {
      roomQueue = { queue: [], isProcessing: false };
      this.messageQueues.set(roomId, roomQueue);
    }

    roomQueue.queue.push(message);

    return this.processRoomQueue(roomId);
  }

  async processRoomQueue(roomId)
  {
    const roomQueue = this.messageQueues.get(roomId);

    if (roomQueue.isProcessing)
    {
      return;
    }

    roomQueue.isProcessing = true;

    try
    {
      while (roomQueue.queue.length > 0)
      {
        const message = roomQueue.queue.shift();
        await this.handleMessage(message);
      }
    }
    finally
    {
      roomQueue.isProcessing = false;

      if (roomQueue.queue.length === 0)
      {
        this.messageQueues.delete(roomId);
        return;
      }

      await this.processRoomQueue(roomId);
    }
  }

  async handleMessage(message)
  {
    // console.dir(message);
    const currentUserId = await this.matrixClient.getUserId();
    const ownMessage = message.sender === currentUserId;
    const origin = ownMessage ? message.content?.['fr.asp.agent_smith.metadata']?.origin : undefined;
    if (ownMessage && (!origin || message.eventType === 'reaction')) return;

    if (message.eventType === 'reaction')
    {
      const streamId = message.roomId;
      const messageId = message.eventId ?? message.event_id ?? null;
      const parentMessageId = message.relatedEventId ?? null;
      const timestamp = typeof message.timestamp === 'string' && message.timestamp.trim()
        ? message.timestamp.trim()
        : new Date().toISOString();
      const senderId = message.sender ?? 'unknown';
      const senderName = this.#extractSenderName(senderId);
      const reactionKey = typeof message.reactionKey === 'string' ? message.reactionKey.trim() : '';

      await this.pushEvent({
        type: 'input_reaction',
        streamId,
        senderId,
        senderName,
        channel: 'matrix',
        messageId,
        parentMessageId,
        timestamp,
        dataType: 'reaction',
        data: {
          channel: 'matrix',
          messageId,
          parentMessageId,
          timestamp,
          reactionKey,
        },
      });

      this.agent.onInput({
        agentInput: this,
        streamId,
      });

      return;
    }

    const content = message.content ?? {};
    const msgtype = content.msgtype ?? message.msgtype;
    const body = content.body ?? message.body ?? '';
    const streamId = message.roomId;
    const messageId = message.eventId ?? message.event_id ?? null;
    const parentMessageId = content?.['m.relates_to']?.['m.in_reply_to']?.event_id
      ?? content?.['m.relates_to']?.event_id
      ?? null;
    const timestamp = typeof message.timestamp === 'string' && message.timestamp.trim()
      ? message.timestamp.trim()
      : new Date().toISOString();
    const senderId = ownMessage ? 'assistant' : (message.sender ?? 'unknown');
    const senderName = ownMessage ? this.agent.name : this.#extractSenderName(senderId);

    if (origin?.source === this.source && origin.streamId === streamId)
    {
      await this.rememberOwnMessage(streamId, this.matrixClient.extractMessageBody(content) ?? body, timestamp, origin);
      return;
    }

    const mimeType =
      content['org.matrix.msc1767.file']?.mimetype
      ?? content.info?.mimetype
      ?? message.info?.mimetype
      ?? null;

    const isImage = msgtype === 'm.image' || mimeType?.startsWith('image/');
    const isAudio = msgtype === 'm.audio' || mimeType?.startsWith('audio/');
    const isFile = msgtype === 'm.file';

    let dataType = 'text';
    let eventType = 'message';
    let data = body;

    if (isImage)
    {
      dataType = 'image';
      eventType = 'image';
    }
    else if (isAudio)
    {
      dataType = 'audio';
      eventType = 'audio';
    }
    else if (isFile)
    {
      dataType = 'file';
      eventType = 'file';
    }

    if (isImage || isAudio || isFile)
    {
      const tempFileManager = this.agent.skills.get('TempFileManagerSkill');

      if (!tempFileManager)
      {
        throw new Error('TempFileManagerSkill is required to handle Matrix files.');
      }

      const file =
        message.file
        ?? content.file
        ?? content['org.matrix.msc1767.file']?.file;
      const ref = this.matrixClient.extractFileRef(content);

      const downloaded = await this.matrixClient.downloadFile(file);

      const resolvedMimeType =
        mimeType
        ?? downloaded.contentType
        ?? downloaded.mimeType
        ?? (isImage ? 'image/png' : isAudio ? 'audio/mpeg' : 'application/octet-stream');

      const extension = AgentUtils.getExtensionFromMimeType(resolvedMimeType, dataType);

      const originalName =
        content['org.matrix.msc1767.file']?.name
        ?? message.filename
        ?? body
        ?? `${dataType}-${Date.now()}.${extension}`;
      const tempFileName = AgentUtils.buildTempAttachmentPath({
        source: 'matrix',
        streamId,
        messageId,
        fileName: originalName,
        extension,
        fallbackType: dataType,
      });

      await tempFileManager.temp_file_remove({ tempFileName }, { agentInput: this, streamId }).catch(() => {});

      await tempFileManager.temp_file_create({
        tempFileName,
        mimeType: resolvedMimeType,
      }, { agentInput: this, streamId });

      const isTextMimeType = AgentUtils.isTextMimeType(resolvedMimeType);
      const writeEncoding = isTextMimeType ? 'utf8' : 'base64';
      const writeContent = isTextMimeType
        ? Buffer.from(downloaded.base64, 'base64').toString('utf8')
        : downloaded.base64;
      const resolvedSize = Number.isFinite(downloaded.size)
        ? downloaded.size
        : Buffer.from(downloaded.base64, 'base64').length;

      if (writeEncoding === 'utf8')
      {
        await tempFileManager.temp_file_insert({
          tempFileName,
          content: writeContent,
          startLine: null,
        }, { agentInput: this, streamId });
      }
      else
      {
        await tempFileManager.appendBuffer({
          tempFileName,
          data: Buffer.from(writeContent, 'base64'),
        }, { agentInput: this, streamId });
      }

      data = {
        tempFileName,
        fileName: originalName,
        mimeType: resolvedMimeType,
        size: resolvedSize,
        ref,
        body: body || null,
        channel: 'matrix',
        messageId,
        parentMessageId,
        timestamp,
        eventId: message.eventId ?? message.event_id ?? null,
      };
    }

    const event = {
      streamId,
      senderId,
      senderName,
      channel: 'matrix',
      messageId,
      parentMessageId,
      timestamp,
      dataType,
      data,
    };
    if (ownMessage)
    {
      const attachments = eventType === 'message' ? [] : [data];
      const text = this.matrixClient.extractMessageBody(content) ?? body;
      await this.recordCrossStreamOutput({ ...event, dataType: 'text', data: text, metadata: { origin }, attachments });
      return;
    }

    await this.pushEvent({ ...event, type: `input_${eventType}` });

    this.agent.onInput({
      agentInput: this,
      streamId,
    });
  }

  async answer(streamId, message)
  {
    await this.matrixClient.sendMessage(streamId, message, true);

    await this.pushEvent({
      type: 'output_message',
      streamId,
      senderId: 'assistant',
      senderName: this.agent?.name || 'assistant',
      dataType: 'text',
      data: message,
      prompt: '',
    });
  }

  #extractSenderName(senderId)
  {
    const localPart = String(senderId || '')
      .replace(/^@/, '')
      .split(':')[0];

    const base = localPart.split('-')[0];
    const words = base.split('.').filter(Boolean);

    return words
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ') || 'Unknown';
  }

}
