import { AgentSkill } from '../../AgentSkill.js';
import { CalendarSchedule } from '../../CalendarSchedule.js';

export class CalendarSkill extends AgentSkill
{
  constructor({ calendarInput })
  {
    super();
    this.calendarInput = calendarInput;
    this.description = 'Manage persistent scheduled wake-ups and abort active calendar executions.';

    const schedule = {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['once', 'recurring'] },
        runAt: { type: ['string', 'null'], description: 'One-shot ISO 8601 timestamp including Z or an explicit UTC offset.' },
        startAt: { type: ['string', 'null'], description: 'First recurring occurrence, in local time without offset.' },
        timeZone: { type: ['string', 'null'], description: 'IANA time zone such as Europe/Paris.' },
        rrule: { type: ['string', 'null'], description: 'RRULE such as FREQ=HOURLY;INTERVAL=2 or FREQ=MONTHLY;BYDAY=1MO.' },
      },
      required: ['kind'],
      additionalProperties: false,
    };
    const replyTo = {
      type: ['object', 'null'],
      description: 'Optional response destination. Use null to clear it.',
      properties: { source: { type: 'string' }, streamId: { type: 'string' } },
      required: ['source', 'streamId'],
      additionalProperties: false,
    };
    const instructions = { type: 'string', description: 'Free text describing what the agent should do at each occurrence.' };
    const id = { type: 'string', description: 'Programming ID returned by calendar_schedule or calendar_list.' };

    this.tools = [
      {
        type: 'function',
        name: 'calendar_schedule',
        description: 'Schedule a future one-shot or recurring wake-up.',
        parameters: {
          type: 'object', properties: { schedule, instructions, replyTo }, required: ['schedule', 'instructions'], additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'calendar_list',
        description: 'List schedules with their id, running flag, active executionId and actual startedAt (UTC ISO 8601 when started).',
        parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      },
      {
        type: 'function',
        name: 'calendar_update',
        description: 'Update a non-running wake-up without changing its stream ID.',
        parameters: { type: 'object', properties: { id, schedule, instructions, replyTo }, required: ['id'], additionalProperties: false },
      },
      {
        type: 'function',
        name: 'calendar_cancel',
        description: 'Delete a programmed wake-up that is not running.',
        parameters: { type: 'object', properties: { id }, required: ['id'], additionalProperties: false },
      },
      {
        type: 'function',
        name: 'calendar_abort',
        description: 'Stop another calendar execution after in-flight work settles and wait for cleanup. Keep future occurrences scheduled.',
        parameters: {
          type: 'object', properties: { executionId: { type: 'string', description: 'Active executionId from calendar_list.' } },
          required: ['executionId'], additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'calendar_record_result',
          description: 'Record a self-contained result for a calendar wake-up without a reply destination. Name the task and state what happened.',
        parameters: { type: 'object', properties: { message: instructions }, required: ['message'], additionalProperties: false },
      },
    ];
  }

  get usage()
  {
    return `
    - Use calendar_schedule for reminders or future work. Write self-contained free-text instructions in the user's language.
    - For relative times such as "in 20 minutes" or "tomorrow", use <current_datetime> at the end of the context, not conversation timestamps.
    - For one-shot events use kind=once and runAt with a UTC offset, e.g. 2026-12-08T15:00:00+01:00.
    - For repeated events use kind=recurring, startAt without offset, timeZone (e.g. Europe/Paris), and an RRULE matching the requested cadence.
    - startAt must be the first actual occurrence and match the rule. Use the agent's default time zone unless the user specifies another.
    - Any RRULE frequency is supported, from SECONDLY to YEARLY. Every two hours: FREQ=HOURLY;INTERVAL=2.
    - Every day: FREQ=DAILY. Four Tuesdays: FREQ=WEEKLY;BYDAY=TU;COUNT=4. Every other Tuesday: FREQ=WEEKLY;INTERVAL=2;BYDAY=TU.
    - The fifteenth of every month: FREQ=MONTHLY;BYMONTHDAY=15. Weekdays use MO,TU,WE,TH,FR,SA,SU.
    - COUNT includes the first occurrence. Use COUNT or UNTIL to end the recurrence. Missed or failed runs are not retried.
    - When the user expects a reminder or answer, set replyTo to the requested source and streamId, normally the requesting conversation.
    - Only set a real communication destination; never assume a chat name is a streamId. Use the destination channel's own messaging tool when due.
    - Without replyTo, perform the work and record the result using calendar_record_result; do not guess a delivery destination.
    - Write the result in the user's language. Identify the scheduled task and state whether it succeeded, failed, or was only partly completed.
    - Include the concrete result or reason, e.g. "The scheduled Nightly Backup task failed because the destination disk was full."
    - Use calendar_list to find IDs. In calendar_update omit fields to keep them, or set replyTo to null to clear it.
    - Use calendar_abort with the active executionId to stop an occurrence without deleting the schedule. An execution cannot abort itself.
    - Use calendar_cancel with the programming id to delete the schedule once it is no longer running.
    - Replacing schedule resets the recurrence count from the new start. Confirm the resulting schedule in natural language, not raw RRULE.
    `;
  }

  getTools(streamId)
  {
    return super.getTools(streamId).filter(({ name }) => name !== 'calendar_record_result' || this.calendarInput.hasStream(streamId));
  }

  #timing(spec)
  {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('Provide a schedule object.');
    const { spec: schedule, firstAt: nextAt, remaining } = new CalendarSchedule(spec);
    if (nextAt <= this.calendarInput.now()) throw new Error('The first occurrence must be in the future.');
    return { schedule, nextAt, remaining };
  }

  #instructions(value)
  {
    if (typeof value !== 'string' || !value.trim() || value.length > 8000)
    {
      throw new Error('Provide instructions between 1 and 8000 characters.');
    }
    return value.trim();
  }

  #replyTo(value)
  {
    if (value == null) return null;
    const { source, streamId } = value;
    if (source === 'calendar' || !this.agent.inputs.some(input => input.source === source)
      || typeof streamId !== 'string' || !streamId.trim() || streamId.length > 1024)
    {
      throw new Error('replyTo must specify a registered communication source and its streamId.');
    }
    return { source, streamId };
  }

  async calendar_schedule(args)
  {
    const entry = new this.calendarInput.scheduleModel();
    Object.assign(entry, this.#timing(args.schedule), {
      agentUuid: this.calendarInput.agentUuid, instructions: this.#instructions(args.instructions), replyTo: this.#replyTo(args.replyTo),
    });
    await entry.save();
    return entry.toEntry();
  }

  async calendar_list()
  {
    const schedules = await this.calendarInput.scheduleModel.list(this.calendarInput.agentUuid);
    return { schedules: schedules.map(entry => ({ ...entry, ...this.calendarInput.getExecutionInfo(entry) })) };
  }

  async calendar_update(args)
  {
    const changes = {
      ...(args.schedule !== undefined ? this.#timing(args.schedule) : {}),
      ...(args.instructions !== undefined ? { instructions: this.#instructions(args.instructions) } : {}),
      ...(args.replyTo !== undefined ? { replyTo: this.#replyTo(args.replyTo) } : {}),
    };
    if (!Object.keys(changes).length) throw new Error('Provide at least one field to update.');
    const entry = await this.calendarInput.scheduleModel.find(this.calendarInput.agentUuid, args.id);
    if (!entry || entry.running) throw new Error('This calendar schedule does not exist or is running.');
    Object.assign(entry, changes);
    await entry.save();
    return entry.toEntry();
  }

  async calendar_cancel({ id })
  {
    const entry = await this.calendarInput.scheduleModel.find(this.calendarInput.agentUuid, id);
    if (!entry || entry.running) throw new Error('This calendar schedule does not exist or is running.');
    await entry.delete();
    return { id, cancelled: true };
  }

  async calendar_abort({ executionId }, context)
  {
    await this.calendarInput.abortExecution(executionId, context);
    return { executionId, aborted: true };
  }

  async calendar_record_result({ message }, context)
  {
    if (context.agentInput !== this.calendarInput) throw new Error('This tool requires an active calendar occurrence.');
    await this.calendarInput.recordResult(context.streamId, this.#instructions(message));
    return { recorded: true };
  }
}
