// Calendar helpers. Days are "YYYY-MM-DD" strings in UTC; working days are Mon–Fri,
// minus the team's days off (holidays) when a set of them is given.
import type { DayString } from './types';

const DAY_MS = 86_400_000;

const parse = (day: DayString): number => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
const format = (ms: number): DayString => new Date(ms).toISOString().slice(0, 10);

/** UTC calendar day of an ISO timestamp (any offset). */
export function toDay(iso: string): DayString {
  return format(new Date(iso).getTime());
}

export function addDays(day: DayString, n: number): DayString {
  return format(parse(day) + n * DAY_MS);
}

/** The team's days off, as a set for quick lookups. */
export type DaysOff = ReadonlySet<DayString>;
const NO_DAYS_OFF: DaysOff = new Set();

export function isWorkingDay(day: DayString, off: DaysOff = NO_DAYS_OFF): boolean {
  const dow = new Date(parse(day)).getUTCDay();
  return dow !== 0 && dow !== 6 && !off.has(day);
}

/** Moves forward n working days (n = 0 returns the same day). */
export function addWorkingDays(day: DayString, n: number, off?: DaysOff): DayString {
  let d = day;
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (isWorkingDay(d, off)) left--;
  }
  return d;
}

/** First working day the team can still work: today if it is one, else the next. */
export function startDay(nowIso: string, off?: DaysOff): DayString {
  let d = toDay(nowIso);
  while (!isWorkingDay(d, off)) d = addDays(d, 1);
  return d;
}

/** Number of working days in [from, to). */
export function workingDaysBetween(from: DayString, to: DayString, off?: DaysOff): number {
  let n = 0;
  for (let d = from; d < to; d = addDays(d, 1)) if (isWorkingDay(d, off)) n++;
  return n;
}

/** Moves back n working days (n = 0 returns the same day). */
export function subtractWorkingDays(day: DayString, n: number, off?: DaysOff): DayString {
  let d = day;
  for (let left = n; left > 0; ) {
    d = addDays(d, -1);
    if (isWorkingDay(d, off)) left--;
  }
  return d;
}

/** Calendar days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: DayString, to: DayString): number {
  return Math.round((parse(to) - parse(from)) / DAY_MS);
}
