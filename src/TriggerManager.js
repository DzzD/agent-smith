import { AgentEventTrigger } from './app/db/models/AgentEventTrigger.js';
import { DbQueryAgentStream } from './app/db/queries/DbQueryAgentStream.js';

export class TriggerManager
{
  constructor(agent)
  {
    this.agent = agent;
  }

  async create({ watchedChannel, watchedStreamId, eventType, filters = {}, description, wakeUp = true, expiresAt = null }, context)
  {
    const { agentInput, streamId } = context;
    if (agentInput?.agent !== this.agent || !this.agent.inputs.includes(agentInput)
      || !streamId || streamId === this.agent.constructor.GLOBAL_STREAM_ID || ['task', 'calendar'].includes(agentInput.source))
    {
      throw new Error('Triggers must be created from an existing, non-temporary conversation stream.');
    }
    if (!this.agent.getInputBySource(watchedChannel)) throw new Error('The watched channel is not registered on this agent.');
    if (description.trim().length === 0) throw new Error('Provide a non-empty trigger description.');
    if (expiresAt !== null && !(Date.parse(expiresAt) > Date.now())) throw new Error('expiresAt must be in the future.');

    const eventManager = this.agent.eventManager;
    const [source, watched] = await Promise.all([
      eventManager.resolveStream(agentInput.source, streamId, { create: false }),
      eventManager.resolveStream(watchedChannel, watchedStreamId, { create: false }),
    ]);
    if (!source || !watched) throw new Error('Both source and watched streams must already exist on this agent.');

    const trigger = new AgentEventTrigger();
    Object.assign(trigger, {
      agentUuid: eventManager.agentUuid, sourceStreamUuid: source.uuid, watchedStreamUuid: watched.uuid,
      eventType, filters, description, wakeUp, expiresAt,
    });
    await trigger.save();
    return this.#describe(trigger.toEntry(), { channel: agentInput.source, streamId }, { channel: watchedChannel, streamId: watchedStreamId });
  }

  async list()
  {
    const agentUuid = this.agent.eventManager.agentUuid;
    const triggers = await AgentEventTrigger.list(agentUuid);
    return await this.#describeAll(agentUuid, triggers);
  }

  async listActiveForStream(channel, streamId)
  {
    const eventManager = this.agent.eventManager;
    if (!eventManager?.agentUuid) return [];

    const stream = await eventManager.resolveStream(channel, streamId, { create: false });
    if (!stream) return [];

    const triggers = await AgentEventTrigger.listActiveForStream(eventManager.agentUuid, stream.uuid, new Date());
    return await this.#describeAll(eventManager.agentUuid, triggers);
  }

  async #describeAll(agentUuid, triggers)
  {
    const streamUuids = [...new Set(triggers.flatMap(trigger => [trigger.sourceStreamUuid, trigger.watchedStreamUuid]))];
    const streams = await DbQueryAgentStream.findByUuids(agentUuid, streamUuids);
    return triggers.flatMap(trigger =>
    {
      const source = streams.get(trigger.sourceStreamUuid);
      const watched = streams.get(trigger.watchedStreamUuid);
      return source && watched ? [this.#describe(trigger, source, watched)] : [];
    });
  }

  async delete(id)
  {
    return await AgentEventTrigger.deleteOwned(this.agent.eventManager.agentUuid, id);
  }

  async observe(event, streamUuid)
  {
    if (!event.type.startsWith('input_')) return;

    const agentUuid = this.agent.eventManager.agentUuid;
    const candidates = await AgentEventTrigger.matching(agentUuid, streamUuid, event.type, new Date());
    const triggers = candidates.filter(trigger => this.#matches(trigger.filters, event));
    const sources = await DbQueryAgentStream.findByUuids(agentUuid, [...new Set(triggers.map(trigger => trigger.sourceStreamUuid))]);

    for (const trigger of triggers)
    {
      const source = sources.get(trigger.sourceStreamUuid);
      if (!source) continue;

      const input = this.agent.getInputBySource(source.channel);
      if (!input) continue;

      try
      {
        await input.injectTriggerEvent({ ...trigger, sourceStreamId: source.streamId }, event);
      }
      catch (error)
      {
        console.error(`[TriggerManager] Could not deliver trigger ${trigger.id} for event ${event.uuid}:`, error);
      }
    }
  }

  #matches({ textContains, ...fields }, event)
  {
    if (textContains !== undefined && (typeof event.data !== 'string' || !event.data.toLowerCase().includes(textContains.toLowerCase())))
    {
      return false;
    }
    return this.#contains(event, fields);
  }

  #contains(value, filter)
  {
    if (Array.isArray(filter))
    {
      return Array.isArray(value) && filter.length === value.length && filter.every((item, index) => this.#contains(value[index], item));
    }
    if (filter && typeof filter === 'object')
    {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
        && Object.entries(filter).every(([key, item]) => Object.hasOwn(value, key) && this.#contains(value[key], item));
    }
    return value === filter;
  }

  #describe({ sourceStreamUuid, watchedStreamUuid, ...trigger }, source, watched)
  {
    return { ...trigger, sourceChannel: source.channel, sourceStreamId: source.streamId, watchedChannel: watched.channel, watchedStreamId: watched.streamId };
  }
}
