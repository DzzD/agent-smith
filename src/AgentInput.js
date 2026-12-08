/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import { randomUUID } from 'node:crypto';
import { AgentEventManager } from './AgentEventManager.js';
import { AgentUtils } from './AgentUtils.js';

export class AgentInput
{
  constructor({ source })
  {
    this.source = source;
    this.agent = null;
    this.streamIds = new Set();
  }

  addStream(streamId)
  {
    this.streamIds.add(streamId);
    return this;
  }

  removeStream(streamId)
  {
    this.streamIds.delete(streamId);
    return this;
  }

  hasStream(streamId)
  {
    return this.streamIds.has(streamId);
  }

  buildStreamPrompt(streamId)
  {
    return [
      '<current_stream>',
      `  <channel>${AgentUtils.escapeXmlText(this.source)}</channel>`,
      `  <stream_id>${AgentUtils.escapeXmlText(streamId)}</stream_id>`,
      '</current_stream>',
    ].join('\n');
  }

  async startTask(streamId)
  {
    console.log(`Starting task for stream ID ${streamId}`);
  }

  async startSubTask(streamId, label, taskUid = '', progressLabel = '')
  {
    console.log(`Subtask start for stream ID ${streamId} [${taskUid || 'no-task-uid'}]: ${label || ''}`);
  }

  async updateSubTaskLabel(streamId, label, taskUid)
  {
  }

  async endSubTask(streamId, taskUid = '', status = 'success', cost = null)
  {
    const costLabel = cost == null ? '' : `, cost: ${cost}`;
    console.log(`Subtask end for stream ID ${streamId} [${taskUid || 'no-task-uid'}]: ${status || 'success'}${costLabel}`);
  }

  async endTask(streamId)
  {
    console.log(`End task for stream ID ${streamId}`);
  }

  async pushEvent(event, { pendingTriggerEvents, ...options } = {})
  {
    if (!event?.streamId)
    {
      throw new Error('streamId is required');
    }

    const pushedEvent = await this.agent.eventManager.push({
      source: this.source,
      ...event,
    }, options);
    if (!pushedEvent) return null;

    const tempFileManager = this.agent.skills.get('TempFileManagerSkill');

    if (tempFileManager)
    {
      await tempFileManager.attachFilesToEvent(pushedEvent, { agentInput: this });
    }

    if (pendingTriggerEvents)
    {
      pendingTriggerEvents.push(pushedEvent);
    }
    else
    {
      await this._observeTriggerEvent(pushedEvent);
    }

    return pushedEvent;
  }

  async _observeTriggerEvent(pushedEvent)
  {
    if (pushedEvent.streamUuid && pushedEvent.type.startsWith('input_'))
    {
      const { streamUuid, ...snapshot } = pushedEvent;
      try
      {
        await this.agent.triggerManager.observe(snapshot, streamUuid);
      }
      catch (error)
      {
        console.error(`[TriggerManager] Could not match triggers for event ${pushedEvent.uuid}:`, error);
      }
    }
  }

  async injectTriggerEvent({ id, description, sourceStreamId, sourceStreamUuid, wakeUp }, event)
  {
    const notification = await this.agent.eventManager.push({
      type: AgentEventManager.TRIGGER_EVENT_TYPE,
      source: this.source,
      streamId: sourceStreamId,
      data: { triggerId: id, description, channel: event.source, streamId: event.streamId, eventId: event.uuid },
    }, { existingStreamUuid: sourceStreamUuid });

    // Same-stream input already schedules a turn once the input has finished handling it.
    if (notification && wakeUp && (event.source !== this.source || event.streamId !== sourceStreamId))
    {
      this.agent.onInput({ agentInput: this, streamId: sourceStreamId });
    }
  }

  async receiveCrossStreamMessage({ origin, streamId, messageId, parentMessageId, message, attachments = [] })
  {
    if (!origin || (origin.source === this.source && origin.streamId === streamId)) return;

    const files = [];
    for (const { fileName, mimeType, dataBase64 } of attachments)
    {
      const data = Buffer.from(dataBase64, 'base64');
      const extension = AgentUtils.getFileExtension(fileName) || AgentUtils.getExtensionFromMimeType(mimeType, 'file');
      const tempFileName = AgentUtils.buildTempAttachmentPath({ source: this.source, streamId, messageId: randomUUID(), fileName, extension });
      await this.agent.skills.get('TempFileManagerSkill').createFile(
        { streamId, tempFileName, mimeType, data }, { agentInput: this, streamId },
      );
      files.push({ tempFileName, name: fileName, mimeType, size: data.length });
    }

    const event = await this.pushEvent({
      type: 'input_message', streamId, messageId: messageId ?? null, parentMessageId: parentMessageId || null,
      senderId: 'assistant', senderName: this.agent.name, dataType: 'text', data: message,
      metadata: { origin }, ...(files.length ? { attachments: files } : {}),
    });
    if (event) this.agent.onInput({ agentInput: this, streamId });
  }

  rememberOwnMessage(streamId, content, datetime, origin)
  {
    const beforeCreatedAt = new Date().toISOString();
    this.agent.memoryEngine?.injectEvent({
      type: 'output_message', datetime, channel: this.source, stream: streamId,
      author: { id: 'assistant', name: this.agent.name }, origin, content,
    }, (limit) => this.agent.eventManager.getMemoryHistory(this.source, streamId, limit, { beforeCreatedAt }));
  }

  async activateCrossStreamOutput(event)
  {
    await this._observeTriggerEvent({ ...event, type: 'input_message' });
    this.agent.onInput({ agentInput: this, streamId: event.streamId });
  }

  async answer(streamId, message)
  {
    throw new Error('answer() not implemented');
  }

  async getStreamUsers(streamId)
  {
    return null;
  }

}
