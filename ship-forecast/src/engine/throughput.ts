// Turns resolution timestamps into "tickets finished per working day" samples.
import { addDays, isWorkingDay, toDay } from './dates';
import type { DayString } from './types';

/** Weekend work is credited to the following Monday, so no finished ticket is lost. */
function creditDay(iso: string): DayString {
  let d = toDay(iso);
  while (!isWorkingDay(d)) d = addDays(d, 1);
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
 * historyStart), up to but not including today: today isn't over yet.
 */
export function dailyThroughput(resolved: string[], nowIso: string, historyDays: number, firstResolved?: string | null): number[] {
  const today = toDay(nowIso);
  const from = historyStart(nowIso, historyDays, firstResolved);
  const counts = new Map<DayString, number>();
  for (const iso of resolved) {
    const d = creditDay(iso);
    if (d >= from && d < today) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const out: number[] = [];
  for (let d = from; d < today; d = addDays(d, 1)) {
    if (isWorkingDay(d)) out.push(counts.get(d) ?? 0);
  }
  return out;
}
