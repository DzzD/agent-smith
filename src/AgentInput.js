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

  async answer(streamId, message)
  {
    throw new Error('answer() not implemented');
  }

  async getStreamUsers(streamId)
  {
    return {};
  }

}
