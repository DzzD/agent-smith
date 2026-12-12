import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Agent } from '../src/Agent.js';
import { CalendarSchedule } from '../src/CalendarSchedule.js';
import { CalendarInput } from '../src/inputs/CalendarInput.js';
import { CalendarSkill } from '../src/skills/ext/CalendarSkill.js';

const recurring = { kind: 'recurring', startAt: '2026-10-20T15:00:00', timeZone: 'Europe/Paris', rrule: 'FREQ=WEEKLY;BYDAY=TU;COUNT=4' };
const once = { kind: 'once', runAt: '2026-10-27T15:00:00+01:00' };

test('weekly recurrence keeps the local hour across DST and rejects mismatched starts', () =>
{
  const schedule = new CalendarSchedule(recurring);
  assert.equal(schedule.firstAt.toISOString(), '2026-10-20T13:00:00.000Z');
  assert.equal(schedule.nextAfter(schedule.firstAt).toISOString(), '2026-10-27T14:00:00.000Z');
  assert.throws(() => new CalendarSchedule({ ...recurring, startAt: '2026-10-21T15:00' }), /match RRULE/);
  assert.throws(() => new CalendarSchedule({ ...once, runAt: '2026-10-27T15:00:00' }), /UTC offset/);
});

test('calendar accepts short intervals, yearly rules and ordinal weekdays', () =>
{
  for (const [rrule, expected] of [
    ['FREQ=SECONDLY;INTERVAL=12', '2026-01-05T09:00:12.000Z'],
    ['FREQ=MINUTELY;INTERVAL=7', '2026-01-05T09:07:00.000Z'],
    ['FREQ=HOURLY;INTERVAL=2', '2026-01-05T11:00:00.000Z'],
    ['FREQ=DAILY;BYDAY=MO,WE,FR', '2026-01-07T09:00:00.000Z'],
    ['RRULE:FREQ=MONTHLY;BYDAY=1MO', '2026-02-02T09:00:00.000Z'],
    ['FREQ=YEARLY;BYMONTH=1;BYDAY=1MO', '2027-01-04T09:00:00.000Z'],
  ])
  {
    const schedule = new CalendarSchedule({ ...recurring, startAt: '2026-01-05T10:00:00', rrule });
    assert.equal(schedule.nextAfter(schedule.firstAt).toISOString(), expected, rrule);
  }
  assert.throws(() => new CalendarSchedule({ ...recurring, rrule: 'FREQ=HOURLY;INTERVAL=-1' }), /positive integer/);
  assert.throws(() => new CalendarSchedule({ ...recurring, rrule: 'FREQ=HOURLY;BYHOUR=24' }), /BYHOUR values/);
  assert.throws(() => new CalendarSchedule({ ...recurring, rrule: 'FREQ=HOURLY;INTERVAL=2;BYHOUR=16' }), /match RRULE/);
  assert.throws(() => new CalendarSchedule({ ...recurring, rrule: 'FREQ=UNKNOWN' }), /Invalid RRULE frequency/);
});

test('a UTC UNTIL ends the recurrence at the correct instant across DST', () =>
{
  const schedule = new CalendarSchedule({
    ...recurring, startAt: '2026-10-24T10:00:00', rrule: 'FREQ=DAILY;UNTIL=20261025T090000Z',
  });
  assert.equal(schedule.firstAt.toISOString(), '2026-10-24T08:00:00.000Z');
  const last = schedule.nextAfter(schedule.firstAt);
  assert.equal(last.toISOString(), '2026-10-25T09:00:00.000Z');
  assert.equal(schedule.nextAfter(last), null);
  assert.throws(() => new CalendarSchedule({ ...recurring, rrule: 'FREQ=DAILY;UNTIL=20261020T120000Z' }), /match RRULE/);
});

test('calendar consumes missed and interrupted occurrences and retains a running one-shot until completion', async (t) =>
{
  let now = new Date('2026-10-27T13:00Z');
  const entries = new Map([
    ['weekly', { id: 'weekly', schedule: recurring, nextAt: new CalendarSchedule(recurring).firstAt, remaining: 4, running: true }],
    ['missed', { id: 'missed', schedule: once, nextAt: new Date('2026-10-27T12:00Z'), remaining: 1 }],
    ['one-shot', {
      id: 'one-shot', schedule: once, nextAt: new CalendarSchedule(once).firstAt, remaining: 1,
      instructions: 'Publier le compte rendu.', replyTo: { source: 'matrix', streamId: '!room:example.test' },
    }],
  ]);
  const events = [];
  const wakes = [];
  const completions = new Map();
  class ScheduleModel
  {
    static async list() { return [...entries.values()]; }
    static async due(_agentUuid, time) { return [...entries.values()].filter(entry => !entry.running && entry.nextAt <= time); }
    static async find(_agentUuid, id) { return entries.has(id) ? Object.assign(new ScheduleModel(), entries.get(id)) : null; }
    async save() { entries.set(this.id, { ...this }); return true; }
    async delete() { return entries.delete(this.id); }
  }
  const input = new CalendarInput({ scheduleModel: ScheduleModel, now: () => now, pollInterval: 5 });
  const agent = new Agent({ agentUid: 'test' });
  agent.registerInput(input);
  agent.eventManager = { agentUuid: 'agent-test', push: async event => events.push(event) };
  agent.runTask = async ({ streamId }) =>
  {
    await new Promise(resolve =>
    {
      completions.set(streamId, resolve);
      wakes.push(streamId);
    });
  };
  await input.start();
  t.after(() => input.stop());
  assert.equal(entries.has('missed'), false);
  assert.equal(entries.get('weekly').remaining, 3);
  assert.equal(entries.get('weekly').nextAt.toISOString(), '2026-10-27T14:00:00.000Z');

  now = new Date('2026-10-27T14:00Z');
  for (let attempt = 0; attempt < 50 && wakes.length < 2; attempt++) await delay(5);
  assert.deepEqual(wakes.sort(), ['one-shot', 'weekly']);
  assert.equal(entries.get('one-shot').running, true);
  assert.equal(events.find(event => event.streamId === 'one-shot').data, 'Publier le compte rendu.');
  assert.match(input.buildStreamPrompt('one-shot'), /<reply_to source="matrix" streamId="!room:example.test"/);
  completions.get('one-shot')();
  completions.get('weekly')();
  for (let attempt = 0; attempt < 50 && (entries.has('one-shot') || entries.get('weekly').running); attempt++) await delay(5);
  assert.equal(entries.has('one-shot'), false);
  assert.equal(entries.get('weekly').remaining, 2);
});

test('calendar edits free-text and clears the reply target without resetting the schedule', async () =>
{
  const stored = new Map();
  class ScheduleModel
  {
    id = 'test-id';
    static async list() { return [...stored.values()]; }
    static async find(agentUuid, id) { return stored.get(id)?.agentUuid === agentUuid ? stored.get(id) : null; }
    async save() { stored.set(this.id, this); return true; }
    async delete() { return stored.delete(this.id); }
    toEntry() { return { ...this }; }
  }
  const input = new CalendarInput({ now: () => new Date('2026-10-20T00:00Z'), scheduleModel: ScheduleModel });
  input.agent = { eventManager: { agentUuid: 'agent-test' } };
  const skill = new CalendarSkill({ calendarInput: input });
  skill.agent = { inputs: [input, { source: 'matrix' }] };
  const replyTo = { source: 'matrix', streamId: 'room' };
  const created = await skill.calendar_schedule({ schedule: once, instructions: 'Rappeler.', replyTo });
  assert.deepEqual(created.replyTo, replyTo);
  const updated = await skill.calendar_update({ id: created.id, instructions: 'Envoyer le bilan.', replyTo: null });
  assert.equal(updated.instructions, 'Envoyer le bilan.');
  assert.equal(updated.replyTo, null);
  assert.deepEqual(updated.schedule, once);
  assert.deepEqual(await skill.calendar_cancel({ id: created.id }), { id: created.id, cancelled: true });
  assert.deepEqual(await skill.calendar_list(), { schedules: [] });
});
