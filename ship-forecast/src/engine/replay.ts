// Track record: replay a finished release from two weeks before its due date,
// using only what was known then, and compare the forecast with what happened.
import { addDays, isWorkingDay, toDay, workingDaysBetween } from './dates';
import { forecastRelease } from './forecast';
import type { DayString, IssueSnapshot, ReleaseInfo } from './types';

/** How far ahead of the due date the replayed forecast is made, in working days. */
export const CALL_AHEAD_DAYS = 10;

export interface PastTicket {
  key: string;
  created: string;
  resolved: string | null;
}

export interface ReplayInput {
  release: ReleaseInfo;
  /** Every ticket in the release, as it ended up. */
  tickets: PastTicket[];
  /** Resolution timestamps of project tickets, covering at least the history window before the call. */
  projectResolved: string[];
  firstResolved?: string | null;
  historyDays: number;
}

export interface Replay {
  release: string;
  /** The day the replayed forecast is made. */
  callDay: DayString;
  dueDate: DayString;
  /** Tickets that existed and were unfinished on the call day. */
  openAtCall: number;
  /** Tickets created after the call day: scope the forecast couldn't have known. */
  addedLater: number;
  chanceByDue: number | null;
  p50: DayString | null;
  p85: DayString | null;
  /** The day the last ticket was finished (or the release date, if it shipped with open tickets). */
  actualFinish: DayString;
  /** Working days the real finish came after the most likely day (negative: before). */
  errorDays: number | null;
  within85: boolean;
  shippedOnTime: boolean;
}

function workingDaysBefore(day: DayString, n: number): DayString {
  let d = day;
  for (let left = n; left > 0; ) {
    d = addDays(d, -1);
    if (isWorkingDay(d)) left--;
  }
  return d;
}

/** Two weeks before the due date, but not before the release started. */
export function callDayFor(release: ReleaseInfo): DayString {
  const call = workingDaysBefore(release.releaseDate!, CALL_AHEAD_DAYS);
  return release.startDate && release.startDate > call ? release.startDate : call;
}

function signedWorkingDays(from: DayString, to: DayString): number {
  return to >= from ? workingDaysBetween(from, to) : -workingDaysBetween(to, from);
}

export function replayRelease(input: ReplayInput, runs?: number): Replay | null {
  const { release, tickets } = input;
  if (!release.releaseDate || tickets.length === 0) return null;
  const callDay = callDayFor(release);

  const known = tickets.filter((t) => toDay(t.created) <= callDay);
  const doneBefore = (t: PastTicket) => t.resolved !== null && toDay(t.resolved) < callDay;
  const open: IssueSnapshot[] = known
    .filter((t) => !doneBefore(t))
    .map((t) => ({
      key: t.key,
      summary: t.key,
      statusName: 'Open',
      statusCategory: 'indeterminate',
      assigneeName: null,
      created: t.created,
      updated: t.created,
      resolved: null,
      blockedBy: [],
      reopenCount: 0,
      addedToReleaseAt: null,
    }));

  const forecast = forecastRelease(
    {
      release: { ...release, released: false },
      issues: open,
      doneCount: known.filter(doneBefore).length,
      historyResolved: input.projectResolved,
      firstResolved: input.firstResolved,
      historyDays: input.historyDays,
      now: `${callDay}T12:00:00.000Z`,
    },
    { runs },
  );

  const allDone = tickets.every((t) => t.resolved !== null);
  const actualFinish = allDone ? tickets.map((t) => toDay(t.resolved!)).sort().at(-1)! : release.releaseDate;

  return {
    release: release.name,
    callDay,
    dueDate: release.releaseDate,
    openAtCall: open.length,
    addedLater: tickets.length - known.length,
    chanceByDue: forecast.chanceByDue,
    p50: forecast.p50,
    p85: forecast.p85,
    actualFinish,
    errorDays: forecast.p50 ? signedWorkingDays(forecast.p50, actualFinish) : null,
    within85: forecast.p85 !== null && actualFinish <= forecast.p85,
    shippedOnTime: actualFinish <= release.releaseDate,
  };
}

/** What the Track record needs from Jira: recent finished releases and the project's finishing history. */
export interface TrackRecordData {
  releases: { release: ReleaseInfo; tickets: PastTicket[] }[];
  projectResolved: string[];
  firstResolved: string | null;
  historyDays: number;
}

/** Replays every release that has a due date and tickets, most recent due date first. */
export function replayAll(data: TrackRecordData, runs?: number): Replay[] {
  return data.releases
    .map(({ release, tickets }) =>
      replayRelease(
        { release, tickets, projectResolved: data.projectResolved, firstResolved: data.firstResolved, historyDays: data.historyDays },
        runs,
      ),
    )
    .filter((r): r is Replay => r !== null)
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate));
}
