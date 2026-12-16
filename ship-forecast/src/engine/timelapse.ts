// "How we got here": the forecast replayed day by day from Jira's own history, the
// events that moved it, and a breakdown of why it moved. Each past day is rebuilt
// from when tickets joined the release, were finished, reopened or got blocked, so
// nothing needs storing. Tickets moved out of the release since can't be seen.
import { addWorkingDays, daysBetween, startDay, subtractWorkingDays, toDay, workingDaysBetween, type DaysOff } from './dates';
import { forecastRelease } from './forecast';
import type { DayString, ForecastData, IssueSnapshot, OtherTeam, RecentDone } from './types';
import { weatherFor, type Weather } from './weather';

/** The replay goes back at most this many working days (8 weeks). */
export const MAX_FRAMES_BACK = 40;
/** Runs per replayed day: enough for a smooth line, fast enough to stream in the browser. */
export const FRAME_RUNS = 2000;
/** The pace is never measured over more than this many calendar days, as in today's forecast. */
const MAX_HISTORY_DAYS = 84;

export interface Frame {
  day: DayString;
  chance: number;
  weather: Weather;
  p50: DayString | null;
}

export interface TimelineEvent {
  day: DayString;
  kind: 'added' | 'finished' | 'reopened' | 'waiting';
  keys: string[];
}

export interface Move {
  label: string;
  /** Percentage points, rounded; positive helps. */
  points: number;
}

/** Day a ticket joined the release: when the release was added to it, or when it was created with it. */
const joined = (t: { created: string; addedToReleaseAt: string | null }) => toDay(t.addedToReleaseAt ?? t.created);
const linkedBy = (day: DayString) => (b: { linkedAt?: string | null }) => !b.linkedAt || toDay(b.linkedAt) <= day;
const offOf = (data: ForecastData): DaysOff => new Set(data.daysOff ?? []);
/** Today's inputs as the page uses them: the replay may carry more history than today's 84-day window. */
const asToday = (data: ForecastData): ForecastData => ({ ...data, historyDays: Math.min(MAX_HISTORY_DAYS, data.historyDays) });

/** A finished ticket as it was while still open. */
function reopenDone(t: RecentDone): IssueSnapshot {
  return {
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
    addedToReleaseAt: t.addedToReleaseAt,
  };
}

/** Open tickets on `day`: joined by then, not finished before it, blocked only by links made by then. */
function openOn(data: ForecastData, day: DayString): IssueSnapshot[] {
  const openNow = data.issues.filter((i) => i.statusCategory !== 'done');
  const doneSince = (data.recentlyDone ?? []).filter((t) => toDay(t.resolved) >= day);
  return [
    ...openNow.filter((i) => joined(i) <= day).map((i) => ({ ...i, blockedBy: i.blockedBy.filter(linkedBy(day)) })),
    ...doneSince.filter((t) => joined(t) <= day).map(reopenDone),
  ];
}

/** Other teams as they were on `day`: their pace then, and each queued ticket further back by what they've finished since. */
function teamsOn(teams: OtherTeam[] | undefined, day: DayString): OtherTeam[] | undefined {
  return teams?.map((t) => {
    const finishedSince = t.historyResolved.filter((iso) => toDay(iso) >= day).length;
    return {
      ...t,
      historyResolved: t.historyResolved.filter((iso) => toDay(iso) < day),
      blockers: t.blockers.map((b) => (b.statusCategory === 'new' ? { ...b, ahead: b.ahead + finishedSince } : b)),
    };
  });
}

/** The release's forecast inputs as they stood on `day` (the history window ends there). Null if nothing was open. */
export function rebuildAt(data: ForecastData, day: DayString): ForecastData | null {
  const today = toDay(data.now);
  const issues = openOn(data, day);
  if (issues.length === 0) return null;
  return {
    release: data.release,
    issues,
    doneCount: 0,
    historyResolved: data.historyResolved.filter((iso) => toDay(iso) < day),
    historyDays: Math.min(MAX_HISTORY_DAYS, data.historyDays - daysBetween(day, today)),
    firstResolved: data.firstResolved,
    daysOff: data.daysOff,
    otherTeams: teamsOn(data.otherTeams, day),
    now: `${day}T12:00:00.000Z`,
  };
}

/** First replayed day: the release's start, or 40 working days back, whichever is later. */
export function replayStart(data: ForecastData): DayString {
  const off = offOf(data);
  const back = subtractWorkingDays(startDay(data.now, off), MAX_FRAMES_BACK, off);
  const s = data.release.startDate;
  return s && s > back ? startDay(`${s}T12:00:00.000Z`, off) : back;
}

/** One frame per working day from `replayStart` to today; [] without a future due date. */
export function timelapse(data: ForecastData, runs = FRAME_RUNS): Frame[] {
  const off = offOf(data);
  const today = startDay(data.now, off);
  const due = data.release.releaseDate;
  if (!due || due < toDay(data.now)) return [];
  const frames: Frame[] = [];
  for (let day = replayStart(data); day < today; day = addWorkingDays(day, 1, off)) {
    const then = rebuildAt(data, day);
    if (!then) continue;
    const f = forecastRelease(then, { runs });
    if (f.chanceByDue !== null) frames.push({ day, chance: f.chanceByDue, weather: weatherFor(f.chanceByDue), p50: f.p50 });
  }
  // Today's frame is the page's own forecast (full runs), so the replay lands exactly on it.
  const now = forecastRelease(asToday(data));
  if (now.chanceByDue !== null) frames.push({ day: today, chance: now.chanceByDue, weather: weatherFor(now.chanceByDue), p50: now.p50 });
  return frames;
}

/** What happened after `from`: tickets added, finished, reopened, and new waits on other teams, by day. */
export function timelineEvents(data: ForecastData, from: DayString): TimelineEvent[] {
  const today = toDay(data.now);
  const out = new Map<string, TimelineEvent>();
  const add = (day: DayString, kind: TimelineEvent['kind'], key: string) => {
    if (day < from || day > today) return;
    const id = `${day}|${kind}`;
    const e = out.get(id) ?? { day, kind, keys: [] };
    if (!e.keys.includes(key)) e.keys.push(key);
    out.set(id, e);
  };
  const done = data.recentlyDone ?? [];
  for (const t of [...data.issues, ...done]) if (t.addedToReleaseAt && joined(t) > from) add(joined(t), 'added', t.key);
  for (const t of done) add(toDay(t.resolved), 'finished', t.key);
  for (const i of data.issues) {
    for (const r of i.reopenedAt ?? []) add(toDay(r), 'reopened', i.key);
    for (const b of i.blockedBy) if (b.linkedAt && !b.done) add(toDay(b.linkedAt), 'waiting', b.key);
  }
  const order: TimelineEvent['kind'][] = ['finished', 'added', 'reopened', 'waiting'];
  return [...out.values()]
    .map((e) => ({ ...e, keys: e.keys.sort() }))
    .sort((a, b) => (a.day === b.day ? order.indexOf(a.kind) - order.indexOf(b.kind) : a.day < b.day ? -1 : 1));
}

/** Resolution times moved `n` working days later, so a past pace can be replayed as if measured today. */
function shiftHistory(resolved: string[], n: number, off: DaysOff): string[] {
  return resolved.map((iso) => `${addWorkingDays(toDay(iso), n, off)}T12:00:00.000Z`);
}

/**
 * Why the chance moved from `from` to now, one cause at a time, each applied on top of the last:
 * work finished, time passing (the work left and the old pace, fewer days left), the pace, work added,
 * and other teams (whatever is left: their queues and new waits). The moves add up to the change.
 */
export function whatMoved(data: ForecastData, from: DayString, runs = FRAME_RUNS): { from: number; to: number; moves: Move[] } {
  const off = offOf(data);
  const chance = (d: ForecastData) => forecastRelease(d, { runs }).chanceByDue ?? 0;
  const then = rebuildAt(data, from);
  const now = forecastRelease(asToday(data)).chanceByDue ?? 0;
  if (!then) return { from: now, to: now, moves: [] };

  const gap = workingDaysBetween(from, startDay(data.now, off), off);
  const thenTeams = then.otherTeams;
  const shiftedTeams = thenTeams?.map((t) => ({ ...t, historyResolved: shiftHistory(t.historyResolved, gap, off) }));
  const realPaceTeams = thenTeams?.map((t) => ({
    ...t,
    historyResolved: data.otherTeams?.find((o) => o.projectKey === t.projectKey)?.historyResolved ?? t.historyResolved,
  }));

  const s0 = chance(then);
  const finishedKeys = new Set((data.recentlyDone ?? []).filter((t) => toDay(t.resolved) >= from).map((t) => t.key));
  const finished: ForecastData = { ...then, issues: then.issues.filter((i) => !finishedKeys.has(i.key)) };
  const passing: ForecastData = {
    ...finished,
    now: data.now,
    historyResolved: shiftHistory(then.historyResolved, gap, off),
    otherTeams: shiftedTeams,
  };
  const pace: ForecastData = {
    ...passing,
    historyResolved: data.historyResolved,
    historyDays: Math.min(MAX_HISTORY_DAYS, data.historyDays),
    otherTeams: realPaceTeams,
  };
  const thenKeys = new Set(then.issues.map((i) => i.key));
  const added: ForecastData = {
    ...pace,
    issues: [
      ...pace.issues,
      ...data.issues
        .filter((i) => i.statusCategory !== 'done' && !thenKeys.has(i.key))
        .map((i) => ({ ...i, blockedBy: i.blockedBy.filter(linkedBy(from)) })),
    ],
  };

  const steps: [string, number][] = [
    ['Work finished', chance(finished)],
    ['Time passing', chance(passing)],
    ['Pace', chance(pace)],
    ['Work added', chance(added)],
    ['Other teams', now],
  ];
  let last = s0;
  const moves: Move[] = [];
  for (const [label, c] of steps) {
    const points = Math.round((c - last) * 100);
    if (Math.abs(points) >= 1) moves.push({ label, points });
    last = c;
  }
  return { from: s0, to: now, moves };
}


/**
 * Where the "what moved it" breakdown starts: the last sunny day when it isn't sunny now (the story
 * people want is how the storm formed), otherwise the first replayed day.
 */
export function breakdownStart(frames: Frame[]): DayString {
  const last = frames[frames.length - 1];
  if (last && last.weather !== 'sunny') {
    for (let i = frames.length - 2; i >= 0; i--) if (frames[i].weather === 'sunny') return frames[i].day;
  }
  return frames[0].day;
}

/**
 * What a replay depends on, as a string: the day, the due date, and each ticket's status and waits.
 * A saved replay is reused only while this stays the same (the page refreshes its data every minute).
 */
export function replayKey(data: ForecastData): string {
  const tickets = data.issues
    .map((i) => `${i.key}:${i.statusCategory}:${i.reopenCount}:${i.blockedBy.map((b) => `${b.key}${b.done ? '+' : '-'}`).join(',')}`)
    .sort()
    .join('|');
  return [toDay(data.now), data.release.id, data.release.releaseDate ?? '', data.doneCount, tickets].join('#');
}
