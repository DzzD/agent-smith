import { Temporal } from '@js-temporal/polyfill';
import rrulePackage from 'rrule';

export class CalendarSchedule
{
  static #localPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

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
    const rule = typeof rrule === 'string' ? rrule.trim().replace(/^RRULE:/i, '') : '';
    const parts = rule.split(';');
    const keys = parts.map(part => part.split('=')[0].toUpperCase());
    if (!keys.includes('FREQ') || new Set(keys).size !== keys.length || keys.some(key => key === 'DTSTART' || key === 'TZID') ||
        !parts.every(part => /^[A-Z]+=[^=:\s]+$/i.test(part)))
    {
      throw new Error('Provide a single RRULE with a FREQ and no duplicate parts. Use startAt and timeZone for the start and time zone.');
    }
    const { RRule } = rrulePackage;
    const options = RRule.parseString(rule);
    if (!Number.isInteger(options.freq) || !RRule.FREQUENCIES[options.freq]) throw new Error('Invalid RRULE frequency.');
    for (const key of ['interval', 'count'])
    {
      if (options[key] !== undefined && (!Number.isSafeInteger(options[key]) || options[key] < 1))
      {
        throw new Error(`RRULE ${key.toUpperCase()} must be a positive integer.`);
      }
    }
    const local = Temporal.PlainDateTime.from(startAt);
    for (const [key, max, startValue] of [['byhour', 23, local.hour], ['byminute', 59, local.minute], ['bysecond', 59, local.second]])
    {
      if (options[key] === undefined) continue;
      const values = [].concat(options[key]);
      if (values.some(value => !Number.isInteger(value) || value < 0 || value > max))
      {
        throw new Error(`RRULE ${key.toUpperCase()} values must be integers between 0 and ${max}.`);
      }
      if (!values.includes(startValue)) throw new Error('startAt must exist in the selected time zone and match RRULE.');
    }
    this.timeZone = timeZone;
    this.firstAt = this.#toInstant(local);
    this.remaining = options.count ?? null;
    this.untilInstant = parts.some(part => /^UNTIL=.*Z$/i.test(part)) ? options.until : null;
    const dtstart = new Date(local.toZonedDateTime('UTC').epochMilliseconds);
    this.rule = new RRule({ ...options, dtstart, count: null, until: this.untilInstant ? null : options.until }, true);
    if (!this.firstAt || (this.untilInstant && this.firstAt > this.untilInstant) ||
      this.rule.after(dtstart, true)?.getTime() !== dtstart.getTime())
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
    if (!this.rule || (this.untilInstant && at >= this.untilInstant)) return null;
    const local = Temporal.Instant.fromEpochMilliseconds(at.getTime()).toZonedDateTimeISO(this.timeZone).toPlainDateTime();
    let cursor = new Date(local.toZonedDateTime('UTC').epochMilliseconds);
    while (true)
    {
      cursor = this.rule.after(cursor);
      if (!cursor) return null;
      const candidate = Temporal.Instant.fromEpochMilliseconds(cursor.getTime()).toZonedDateTimeISO('UTC').toPlainDateTime();
      const instant = this.#toInstant(candidate);
      if (instant && instant > at) return this.untilInstant && instant > this.untilInstant ? null : instant;
    }
  }
}
