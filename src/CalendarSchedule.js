import { Temporal } from '@js-temporal/polyfill';
import rrulePackage from 'rrule';

export class CalendarSchedule
{
  static #localPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;
  static #ruleParts = /^(?:FREQ=(?:DAILY|WEEKLY|MONTHLY)|INTERVAL=[1-9]\d{0,8}|COUNT=[1-9]\d{0,8}|BYDAY=(?:MO|TU|WE|TH|FR|SA|SU)(?:,(?:MO|TU|WE|TH|FR|SA|SU))*|BYMONTHDAY=(?:[1-9]|[12]\d|3[01])(?:,(?:[1-9]|[12]\d|3[01]))*)$/;

  constructor({ kind, runAt, startAt, timeZone, rrule } = {})
  {
    if (kind === 'once')
    {
      if (typeof runAt !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(runAt))
      {
        throw new Error('runAt must include Z or a UTC offset.');
      }
      this.firstAt = new Date(Temporal.Instant.from(runAt).epochMilliseconds);
      this.remaining = 1;
      this.spec = { kind, runAt };
      return;
    }
    if (kind !== 'recurring' || !CalendarSchedule.#localPattern.test(startAt ?? '') || typeof timeZone !== 'string' || !/^[A-Za-z]/.test(timeZone))
    {
      throw new Error('A recurring schedule requires a local startAt and an IANA timeZone.');
    }
    const parts = typeof rrule === 'string' && rrule.length <= 256 ? rrule.split(';') : [];
    const keys = parts.map(part => part.split('=')[0]);
    if (!keys.includes('FREQ') || new Set(keys).size !== keys.length ||     !parts.every(part => CalendarSchedule.#ruleParts.test(part)))
    {
      throw new Error('Use a DAILY, WEEKLY or MONTHLY RRULE with optional INTERVAL, COUNT, BYDAY or BYMONTHDAY.');
    }
        const { RRule } = rrulePackage;
    const options = RRule.parseString(rrule);
    if ((keys.includes('BYDAY') && options.freq !== RRule.WEEKLY) || (keys.includes('BYMONTHDAY') && options.freq !== RRule.MONTHLY))
    {
      throw new Error('Use BYDAY for weekly schedules and BYMONTHDAY for monthly schedules.');
    }
    const local = Temporal.PlainDateTime.from(startAt);
    this.timeZone = timeZone;
    this.firstAt = this.#toInstant(local);
    this.remaining = options.count ?? null;
    const dtstart = new Date(local.toZonedDateTime('UTC').epochMilliseconds);
    this.rule = new RRule({ ...options, dtstart, count: null }, true);
    if (!this.firstAt || this.rule.after(dtstart, true)?.getTime() !== dtstart.getTime())
    {
      throw new Error('startAt must exist in the selected time zone and match RRULE.');
    }
    this.spec = { kind, startAt, timeZone, rrule };
  }

  #toInstant(local)
  {
    const zoned = local.toZonedDateTime(this.timeZone, { disambiguation: 'earlier' });
    return zoned.toPlainDateTime().equals(local) ? new Date(zoned.epochMilliseconds) : null;
  }

  nextAfter(at)
  {
    if (!this.rule) return null;
    const local = Temporal.Instant.fromEpochMilliseconds(at.getTime()).toZonedDateTimeISO(this.timeZone).toPlainDateTime();
    let cursor = new Date(local.toZonedDateTime('UTC').epochMilliseconds);
    while (true)
    {
      cursor = this.rule.after(cursor);
      if (!cursor) return null;
      const candidate = Temporal.Instant.fromEpochMilliseconds(cursor.getTime()).toZonedDateTimeISO('UTC').toPlainDateTime();
      const instant = this.#toInstant(candidate);
      if (instant) return instant;
    }
  }
}
