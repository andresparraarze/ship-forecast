// Turns resolution timestamps into "tickets finished per working day" samples.
import { addDays, isWorkingDay, toDay, type DaysOff } from './dates';
import type { DayString } from './types';

/** Weekend (and day-off) work is credited to the next working day, so no finished ticket is lost. */
function creditDay(iso: string, off?: DaysOff): DayString {
  let d = toDay(iso);
  while (!isWorkingDay(d, off)) d = addDays(d, 1);
  return d;
}

/**
 * First day of the history window: `historyDays` before today, or the day the
 * project first finished anything if that is later. Before that the project
 * wasn't working yet, so those days are not real "finished nothing" days.
 */
export function historyStart(nowIso: string, historyDays: number, firstResolved?: string | null): DayString {
  const from = addDays(toDay(nowIso), -historyDays);
  if (!firstResolved) return from;
  const first = creditDay(firstResolved);
  return first > from ? first : from;
}

/**
 * Count of tickets finished on each working day of the history window (see
 * historyStart), up to but not including today: today isn't over yet. Days off
 * are left out: a holiday with nothing finished isn't a slow day.
 */
export function dailyThroughput(
  resolved: string[],
  nowIso: string,
  historyDays: number,
  firstResolved?: string | null,
  off?: DaysOff,
): number[] {
  const today = toDay(nowIso);
  const from = historyStart(nowIso, historyDays, firstResolved);
  const counts = new Map<DayString, number>();
  for (const iso of resolved) {
    const d = creditDay(iso, off);
    if (d >= from && d < today) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const out: number[] = [];
  for (let d = from; d < today; d = addDays(d, 1)) {
    if (isWorkingDay(d, off)) out.push(counts.get(d) ?? 0);
  }
  return out;
}
