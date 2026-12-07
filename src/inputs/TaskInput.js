import { randomUUID } from 'node:crypto';
import { AgentInput } from '../AgentInput.js';

export class TaskInput extends AgentInput
{
  static #maxProgressLabelLength = 64; // WebChat truncates labels beyond this length.

  #tasks = new Map();
  #maxDepth;
  #maxActive;

  constructor({ maxDepth = 2, maxActive = 8 } = {})
  {
    super({ source: 'task' });
    this.#maxDepth = maxDepth;
    this.#maxActive = maxActive;
  }

  async start()
  {
  }

  async delegate({ name, instructions, context, files = [] }, parent)
  {
    if (parent?.agentInput?.agent !== this.agent || !parent.streamId) throw new Error('Delegation requires an active parent context.');
    if (!Array.isArray(files) || files.length > 8 || files.some(name => typeof name !== 'string' || !name.trim() || name.includes('\0')))
    {
      throw new Error('Provide up to eight temporary file names from the parent stream.');
    }
    const parentTask = parent.agentInput === this ? this.#tasks.get(parent.streamId) : null;
    if (parent.agentInput === this && !parentTask) throw new Error('The parent task is no longer active.');
    const depth = (parentTask?.depth ?? 0) + 1;
    if (depth > this.#maxDepth) throw new Error('Delegation depth limit reached.');
    if (this.#tasks.size >= this.#maxActive) throw new Error('Concurrent delegation limit reached.');

    const streamId = randomUUID();
    const completion = Promise.withResolvers();
    const tracksProgress = name && parent.taskUid && (parent.agentInput.source === 'webchat' || parentTask?.progress);
    const progress = tracksProgress ? { active: new Map(), pending: Promise.resolve(), closed: false } : null;
    this.#tasks.set(streamId, { parent, depth, completion, name, progress });
    try
    {
      const attachments = files.length ? await this.#copyInputFiles(files, parent, streamId) : [];
      const pendingTriggerEvents = [];
      const event = await this.pushEvent({
        type: 'input_message', streamId, messageId: streamId, senderId: 'task', senderName: 'Delegating agent', dataType: 'json',
        data: { instructions, ...(context ? { context } : {}) },
        ...(attachments.length ? { attachments } : {}),
      }, { pendingTriggerEvents });
      if (event.type !== 'input_message' || event.data?.omitted) throw new Error('The delegated instructions could not be persisted.');
      await this._observeTriggerEvent(event);
      this.agent.onInput({ agentInput: this, streamId });
      return await completion.promise;
    }
    finally
    {
      try
      {
        await this.agent.eventManager.deleteTaskStream(streamId);
      }
      finally
      {
        this.#tasks.delete(streamId);
        this.removeStream(streamId);
      }
    }
  }

  async startSubTask(streamId, label, taskUid, progressLabel = '')
  {
    await super.startSubTask(streamId, label, taskUid);
    // Tool labels can contain private arguments (e.g. URLs or file names).
    await this.updateSubTaskLabel(streamId, progressLabel, taskUid);
  }

  async updateSubTaskLabel(streamId, label, taskUid)
  {
    const task = this.#tasks.get(streamId);
    if (!task?.progress || task.progress.closed || !label || task.progress.active.get(taskUid) === label) return;

    task.progress.active.set(taskUid, label);
    await this.#publishProgress(task);
  }

  async endSubTask(streamId, taskUid, status, cost)
  {
    await super.endSubTask(streamId, taskUid, status, cost);
    const task = this.#tasks.get(streamId);
    if (!task?.progress || task.progress.closed || !task.progress.active.delete(taskUid)) return;

    await this.#publishProgress(task);
  }

  async #publishProgress({ name, parent, progress })
  {
    const count = progress.active.size;
    const action = count > 1 ? `💻 ${count} tasks running` : progress.active.values().next().value;
    const prefix = '🕵️ ';
    const suffix = action ? ` : ${action}` : '';
    const available = Math.max(16, TaskInput.#maxProgressLabelLength - prefix.length - suffix.length);
    const displayName = name.length > available ? `${name.slice(0, available - 1)}…` : name;
    const label = `${prefix}${displayName}${suffix}`;

    // Await delivery in order so an older label cannot replace a newer one.
    progress.pending = progress.pending.then(async () =>
    {
      try
      {
        await parent.agentInput.updateSubTaskLabel(parent.streamId, label, parent.taskUid);
      }
      catch (error)
      {
        console.warn(`[TaskInput] Unable to update delegated progress [${parent.streamId}] [${parent.taskUid}]:`, error);
      }
    });
    await progress.pending;
  }

  async #copyInputFiles(names, parent, streamId)
  {
    const manager = this.agent.skills.get('TempFileManagerSkill');
    if (!manager) throw new Error('Passing files requires TempFileManagerSkill.');

    const child = { agentInput: this, streamId };
    const attachments = [];
    for (const name of new Set(names))
    {
      const file = await manager._getFile(name, parent.streamId, false, parent);
      if (!file.data) throw new Error(`The file has no stored content: ${name}`);
      await manager.createFile({ streamId, tempFileName: name, mimeType: file.mimeType, description: file.description, data: file.data }, child);
      attachments.push({ name, tempFileName: name, mimeType: file.mimeType, size: file.data.length, storedInTempFile: true });
    }
    return attachments;
  }

  buildStreamPrompt(streamId)
  {
    return `${super.buildStreamPrompt(streamId)}\n<delegated_task>Return your result to the parent using yield_until_next_event, not a channel send.</delegated_task>`;
  }

  async finishDelegation(streamId, { result, files = [] })
  {
    const task = this.#tasks.get(streamId);
    if (!task) throw new Error('This delegated task is not active.');
    if (typeof result !== 'string' || !result.trim() || result.length > 12000 || result.includes('\0'))
    {
      throw new Error('Provide a task result between 1 and 12000 characters.');
    }
    if (!Array.isArray(files) || files.length > 8 || files.some(name => typeof name !== 'string' || !name.trim()))
    {
      throw new Error('Provide up to eight temporary file names from this task stream.');
    }
    task.result = { result, files: [...new Set(files)] };
  }

  async endTask(streamId, { failed } = {})
  {
    const task = this.#tasks.get(streamId);
    if (!task) return;
    if (task.progress)
    {
      task.progress.closed = true;
      await task.progress.pending;
    }
    try
    {
      if (failed || !task.result) throw new Error('The delegated task ended without a result.');
      const { result, files } = task.result;
      const exported = [];
      if (files.length)
      {
        const manager = this.agent.skills.get('TempFileManagerSkill');
        if (!manager) throw new Error('Returning files requires TempFileManagerSkill.');
        const child = { agentInput: this, streamId };
        const selected = await Promise.all(files.map(name => manager._getFile(name, streamId, false, child)));
        for (const file of selected)
        {
          const tempFileName = `task/${streamId}/${file.name}`;
          await manager.createFile({
            streamId: task.parent.streamId, tempFileName, mimeType: file.mimeType, description: file.description, data: file.data,
          }, task.parent);
          exported.push({ originalName: file.name, tempFileName });
        }
      }
      task.completion.resolve({ ok: true, result, files: exported });
    }
    catch (error)
    {
      task.completion.reject(error);
    }
  }
}
