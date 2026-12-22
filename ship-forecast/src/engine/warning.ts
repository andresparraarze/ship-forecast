// Storm warning: how the chance has moved since a week ago, and why.
// The forecast is rebuilt as it stood then from Jira's own history (when each
// ticket joined the release and when it was finished), so nothing needs storing.
// Tickets moved out of the release since then can't be seen, so a scope cut never
// looks like a drop: this can miss an improvement but never invent a warning.
import { startDay, subtractWorkingDays, toDay } from './dates';
import { forecastRelease, type Forecast } from './forecast';
import { rebuildAt } from './timelapse';
import type { DayString, ForecastData } from './types';

export type { RecentDone } from './types';

/** How far back the comparison looks, in working days (one week). */
export const LOOKBACK_DAYS = 5;
/** A fall of at least this much (15 points) is a storm warning. */
export const WARNING_DROP = 0.15;

export interface Change {
  /** The day the earlier forecast is rebuilt for. */
  since: DayString;
  /** Chance of shipping by the due date then, and now. */
  before: number;
  now: number;
  warning: boolean;
  /** Tickets that joined the release after `since`. */
  added: string[];
  /** Tickets that started waiting on another team's unfinished ticket after `since`. */
  waits?: { key: string; on: string }[];
  /** Tickets in the release finished since `since`. */
  finished: number;
  /** The team's pace (tickets a week) as measured then, and now. */
  paceBefore: number;
  paceNow: number;
  remaining: number;
}

/** Day a ticket joined the release: when the release was added to it, or when it was created with it. */
const joined = (t: { created: string; addedToReleaseAt: string | null }) => toDay(t.addedToReleaseAt ?? t.created);

export function changeSince(data: ForecastData, current: Forecast, runs?: number): Change | null {
  const { release } = data;
  const today = toDay(data.now);
  if (!release.releaseDate || release.releaseDate < today || current.chanceByDue === null) return null;
  const off = new Set(data.daysOff ?? []);
  const since = subtractWorkingDays(startDay(data.now, off), LOOKBACK_DAYS, off);
  if (release.startDate && release.startDate > since) return null;

  const openNow = data.issues.filter((i) => i.statusCategory !== 'done');
  const recentlyDone = (data.recentlyDone ?? []).filter((t) => toDay(t.resolved) >= since);
  const rebuilt = rebuildAt(data, since);
  if (!rebuilt) return null;
  const then = forecastRelease(rebuilt, { runs });
  if (then.chanceByDue === null) return null;

  const outside = new Set((data.otherTeams ?? []).flatMap((t) => t.blockers.map((b) => b.key)));
  const before = then.chanceByDue;
  const now = current.chanceByDue;
  return {
    since,
    before,
    now,
    warning: before - now >= WARNING_DROP,
    added: [...openNow, ...recentlyDone]
      .filter((t) => joined(t) > since)
      .map((t) => t.key)
      .sort(compareKeys),
    waits: openNow
      .flatMap((i) => i.blockedBy.filter((b) => !b.done && outside.has(b.key) && b.linkedAt && toDay(b.linkedAt) > since).map((b) => ({ key: i.key, on: b.key })))
      .sort((a, b) => compareKeys(a.key, b.key) || compareKeys(a.on, b.on)),
    finished: recentlyDone.length,
    paceBefore: then.throughputPerWeek,
    paceNow: current.throughputPerWeek,
    remaining: current.remaining,
  };
}

function compareKeys(a: string, b: string): number {
  const [pa, na] = a.split('-');
  const [pb, nb] = b.split('-');
  return pa === pb ? Number(na) - Number(nb) : pa < pb ? -1 : 1;
}
