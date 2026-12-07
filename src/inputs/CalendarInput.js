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
        const pendingTriggerEvents = [];
        const event = await this.pushEvent({
          type: 'input_message', streamId: entry.id, senderId: 'calendar', senderName: 'Calendar',
          messageId: `${entry.id}:${entry.nextAt.toISOString()}`, dataType: 'text', data: entry.instructions,
          metadata: { scheduledAt: entry.nextAt.toISOString(), replyTo: entry.replyTo },
        }, { pendingTriggerEvents });
        this.#active.set(entry.id, entry);
        if (event) await this._observeTriggerEvent(event);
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

  async endTask(streamId)
  {
    const entry = this.#active.get(streamId);
    if (!entry) return;
    try
    {
      if (!this.#stopped) await this.#advance(entry, this.now());
    }
    finally
    {
      this.#active.delete(streamId);
      this.removeStream(streamId);
    }
  }

  buildStreamPrompt(streamId)
  {
    const entry = this.#active.get(streamId);
    if (!entry) return super.buildStreamPrompt(streamId);
    const { replyTo } = entry;
    const destination = replyTo
      ? `<reply_to source="${AgentUtils.escapeXmlAttribute(replyTo.source)}" streamId="${AgentUtils.escapeXmlAttribute(replyTo.streamId)}" />`
      : '<reply_to />';
    return `${super.buildStreamPrompt(streamId)}\n<calendar_execution scheduledAt="${entry.nextAt.toISOString()}">${destination}</calendar_execution>`;
  }

  async recordResult(streamId, message)
  {
    if (!this.#active.has(streamId)) throw new Error('This tool requires an active calendar occurrence.');
    await this.pushEvent({ type: 'output_message', streamId, senderId: 'assistant', dataType: 'text', data: message });
  }
}
