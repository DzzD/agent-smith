/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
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

  async pushEvent(event, options)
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

    return pushedEvent;
  }

  async receiveInternalMessage({ streamId, message }, { agentInput, streamId: sourceStreamId })
  {
    const stream = await this.agent.eventManager.resolveStream(this.source, streamId, { create: false });
    if (!stream) throw new Error('The destination stream does not exist on this agent.');

    const messageEvent = AgentEventManager.prepareEvent({
      type: AgentEventManager.INTERNAL_MESSAGE_TYPE,
      source: this.source,
      streamId,
      sourceChannel: agentInput.source,
      sourceStreamId,
      dataType: 'text',
      data: message,
    });
    const limit = this.agent.eventMaxSize;
    if (limit > 0 && AgentEventManager.measureEvent(messageEvent) > limit)
    {
      throw new Error('The internal message exceeds the event size limit. Send a shorter message.');
    }

    const event = await this.pushEvent(messageEvent, { existingStreamUuid: stream.uuid });
    if (!event) throw new Error('The destination stream no longer exists.');
    if (event.type !== AgentEventManager.INTERNAL_MESSAGE_TYPE || event.data?.omitted)
    {
      throw new Error('The internal message could not be stored.');
    }

    this.agent.onInput({ agentInput: this, streamId });
    return event;
  }

  async injectTriggerEvent({ id, description, sourceStreamId, sourceStreamUuid, wakeUp }, event)
  {
    // Persist directly: the snapshot must not reassign any of the watched event's attachments.
    const notification = await this.agent.eventManager.push({
      type: AgentEventManager.TRIGGER_EVENT_TYPE,
      source: this.source,
      streamId: sourceStreamId,
      data: { triggerId: id, description, event: JSON.parse(JSON.stringify(event)) },
    }, { existingStreamUuid: sourceStreamUuid });

    // Same-stream input already schedules a turn once the input has finished handling it.
    if (notification && wakeUp && (event.source !== this.source || event.streamId !== sourceStreamId))
    {
      this.agent.onInput({ agentInput: this, streamId: sourceStreamId });
    }
  }

  async answer(streamId, message)
  {
    throw new Error('answer() not implemented');
  }

  async getStreamUsers(streamId)
  {
    return {};
  }

}
