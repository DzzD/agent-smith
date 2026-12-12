import { AgentInput } from '../AgentInput.js';
import { AgentUtils } from '../AgentUtils.js';
import { CalendarSchedule } from '../CalendarSchedule.js';
import { AgentCalendarSchedule } from '../app/db/models/AgentCalendarSchedule.js';

export class CalendarInput extends AgentInput
{
  #timer;
  #active = new Map();
  #polling;
  #stopped = false;

  constructor({ scheduleModel = AgentCalendarSchedule, pollInterval = 1000, now = () => new Date() } = {})
  {
    super({ source: 'calendar' });
    this.scheduleModel = scheduleModel;
    this.pollInterval = pollInterval;
    this.now = now;
  }

  get agentUuid()
  {
    return this.agent.eventManager.agentUuid;
  }

  async start()
  {
    if (!this.agentUuid) throw new Error('Calendar agent is not registered.');
    const startedAt = this.now();
    // Run only one calendar scheduler per agent: startup treats running rows as interrupted.
    for (const entry of await this.scheduleModel.list(this.agentUuid))
    {
      if (!entry.running && entry.nextAt >= startedAt) continue;
      const schedule = await this.scheduleModel.find(this.agentUuid, entry.id);
      if (schedule) await this.#advance(schedule, startedAt);
    }
    this.#stopped = false;
    this.#arm();
  }

  async stop()
  {
    this.#stopped = true;
    clearTimeout(this.#timer);
    await this.#polling;
  }

  #arm()
  {
    if (this.#stopped) return;
    this.#timer = setTimeout(() =>
    {
      this.#polling = this.#poll().catch(error => console.error('[Calendar] Poll failed:', error)).finally(() => this.#arm());
    }, this.pollInterval);
    this.#timer.unref();
  }

  async #poll()
  {
    const now = this.now();
    for (const candidate of await this.scheduleModel.due(this.agentUuid, now))
    {
      if (this.#active.has(candidate.id)) continue;
      const entry = await this.scheduleModel.find(this.agentUuid, candidate.id);
      if (!entry || entry.running || entry.nextAt > now) continue;
      entry.running = true;
      if (!await entry.save()) continue;
      try
      {
        const scheduledAt = entry.nextAt.toISOString();
        const executionId = this.#executionId(entry);
        const pendingTriggerEvents = [];
        const event = await this.pushEvent({
          type: 'input_message', streamId: entry.id, senderId: 'calendar', senderName: 'Calendar',
          messageId: executionId, dataType: 'text', data: entry.instructions,
          metadata: { scheduledAt, replyTo: entry.replyTo },
        }, { pendingTriggerEvents });
        if (event) await this._observeTriggerEvent(event);
        const { promise, resolve } = Promise.withResolvers();
        this.#active.set(entry.id, {
          entry, scheduledAt, executionId, startedAt: null, controller: new AbortController(), done: promise, finish: resolve,
        });
        this.agent.onInput({ agentInput: this, streamId: entry.id });
      }
      catch (error)
      {
        this.#active.delete(entry.id);
        await this.#advance(entry, this.now());
        console.error(`[Calendar] Dispatch failed [${entry.id}]:`, error);
      }
    }
  }

  async #advance(entry, cutoff)
  {
    const schedule = new CalendarSchedule(entry.schedule);
    let { nextAt, remaining } = entry;
    do
    {
      if (remaining !== null) remaining--;
      nextAt = remaining === 0 ? null : schedule.nextAfter(nextAt);
    }
    while (nextAt && nextAt < cutoff);
    if (!nextAt)
    {
      await entry.delete();
      return;
    }
    Object.assign(entry, { nextAt, remaining, running: false });
    await entry.save();
  }

  #executionId(entry)
  {
    return `${entry.id}:${entry.nextAt.toISOString()}`;
  }

  getExecutionInfo(entry)
  {
    const execution = this.#active.get(entry.id);
    return execution?.executionId === this.#executionId(entry)
      ? { executionId: execution.executionId, startedAt: execution.startedAt }
      : { executionId: null, startedAt: null };
  }

  getTaskSignal(streamId)
  {
    return this.#active.get(streamId)?.controller.signal;
  }

  async startTask(streamId)
  {
    const execution = this.#active.get(streamId);
    if (execution) execution.startedAt = this.now().toISOString();
  }

  async abortExecution(executionId, { agentInput, streamId, signal } = {})
  {
    const execution = [...this.#active.values()].find(active => active.executionId === executionId);
    if (!execution) throw new Error('This calendar execution is not active.');
    if (agentInput === this && streamId === execution.entry.id) throw new Error('A calendar execution cannot abort itself.');
    signal?.throwIfAborted();
    execution.controller.abort();
    signal?.throwIfAborted();
    if (!signal)
    {
      const error = await execution.done;
      if (error) throw error;
      return;
    }

    const { promise, resolve } = Promise.withResolvers();
    const onAbort = () => resolve(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    try
    {
      const error = await Promise.race([execution.done, promise]);
      if (error) throw error;
    }
    finally
    {
      signal.removeEventListener('abort', onAbort);
    }
  }

  async endTask(streamId)
  {
    const execution = this.#active.get(streamId);
    if (!execution) return;
    let completionError;
    try
    {
      if (!this.#stopped) await this.#advance(execution.entry, this.now());
    }
    catch (error)
    {
      completionError = error;
      throw error;
    }
    finally
    {
      this.#active.delete(streamId);
      this.removeStream(streamId);
      execution.finish(completionError);
    }
  }

  buildStreamPrompt(streamId)
  {
    const execution = this.#active.get(streamId);
    if (!execution) return super.buildStreamPrompt(streamId);
    const { replyTo } = execution.entry;
    const destination = replyTo
      ? `<reply_to source="${AgentUtils.escapeXmlAttribute(replyTo.source)}" streamId="${AgentUtils.escapeXmlAttribute(replyTo.streamId)}" />`
      : '<reply_to />';
    const executionId = AgentUtils.escapeXmlAttribute(execution.executionId);
    const occurrence = `<calendar_execution id="${executionId}" scheduledAt="${execution.scheduledAt}">${destination}</calendar_execution>`;
    return `${super.buildStreamPrompt(streamId)}\n${occurrence}`;
  }

  async recordResult(streamId, message)
  {
    if (!this.#active.has(streamId)) throw new Error('This tool requires an active calendar occurrence.');
    await this.pushEvent({ type: 'output_message', streamId, senderId: 'assistant', dataType: 'text', data: message });
  }
}
