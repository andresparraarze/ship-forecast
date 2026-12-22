// The forecast for one release: chance of shipping by the due date, likely
// finish dates, the chance-by-date curve and the ranked risks.
// Pure function of its inputs, so the browser can re-run it instantly for what-ifs.

import { addDays, addWorkingDays, startDay, toDay, workingDaysBetween, type DaysOff } from './dates';
import { activeBlockers, simulateBlockers, UNBLOCK_DAYS, type Front } from './fronts';
import { estimateSampler, historySampler, simulateFinish, type SamplerFactory } from './montecarlo';
import { mulberry32 } from './rng';
import { assessRisks, type IssueRisk } from './risks';
import { dailyThroughput, historyStart } from './throughput';
import type { DayString, ForecastData, OtherTeam } from './types';
import { weatherFor, type Weather } from './weather';

/** Fewer finished tickets than this in the history window means "low confidence". */
export const MIN_HISTORY = 15;
/** Pace assumed on a site with no finished work at all (tickets per working day). */
export const ASSUMED_RATE = 1;
const DEFAULT_RUNS = 10_000;
const DEFAULT_SEED = 20261222;
const MAX_CURVE_POINTS = 60;
/** Simulated futures stop after about a year of working days; later finishes count as "over a year". */
const HORIZON_DAYS = 260;

export interface CurvePoint {
  day: DayString;
  /** Working days after the forecast's start day (0 = start). Long curves skip days. */
  index: number;
  /** Chance (0–1) that everything is done by the end of this day. */
  chance: number;
}

export interface Forecast {
  /** The first working day of the forecast ("today", or the next working day). */
  start: DayString;
  total: number;
  done: number;
  remaining: number;
  /** 'history' = Monte Carlo on real throughput; 'estimate' = thin-history fallback. */
  method: 'history' | 'estimate';
  lowConfidence: boolean;
  /** True when there was no finished work at all and a default pace was assumed. */
  assumedPace: boolean;
  throughputPerWeek: number;
  /** Finished tickets the pace was measured on. */
  historyTickets: number;
  /** Calendar days of history the pace was measured over (shorter for a young project). */
  historyDaysUsed: number;
  dueDate: DayString | null;
  chanceByDue: number | null;
  /** The chance if nothing had to wait on other teams; equals chanceByDue when nothing does. */
  chanceWithoutFronts: number | null;
  /** Other teams' tickets that release work waits on, least likely in time first. */
  fronts: Front[];
  weather: Weather | null;
  /** Dates by which the release is done with 5/50/85/95% chance; null = not within a year. */
  p5: DayString | null;
  p50: DayString | null;
  p85: DayString | null;
  p95: DayString | null;
  /** The real chance of being done by the p85/p95 day: at least 85%/95%, often more, since tickets finish in steps. */
  p85Chance: number | null;
  p95Chance: number | null;
  curve: CurvePoint[];
  /** The team's days off the forecast skipped (sorted). */
  daysOff: DayString[];
  /** Chance (0–1) of being done by the end of each working day from `start`, unthinned, through the curve's end. */
  chances: number[];
  risks: IssueRisk[];
  excluded: string[];
  runs: number;
}

export interface ForecastOptions {
  /** Ticket keys taken out of the release for a what-if. */
  excludeKeys?: string[];
  runs?: number;
  seed?: number;
}

interface Pace {
  makeSampler: SamplerFactory;
  method: Forecast['method'];
  assumedPace: boolean;
  perDay: number;
  /** Finished tickets in the history window. */
  tickets: number;
}

function choosePace(data: ForecastData, done: number, today: DayString, off: DaysOff): Pace {
  const samples = dailyThroughput(data.historyResolved, data.now, data.historyDays, data.firstResolved, off);
  const total = samples.reduce((s, x) => s + x, 0);
  if (total >= MIN_HISTORY) {
    return { makeSampler: historySampler(samples), method: 'history', assumedPace: false, perDay: total / samples.length, tickets: total };
  }

  // Thin history: prefer the release's own pace, then whatever project history exists.
  const releaseStart =
    data.release.startDate ?? data.issues.map((i) => toDay(i.created)).sort()[0] ?? today;
  const releaseDays = workingDaysBetween(releaseStart, today, off);
  let perDay: number;
  let assumedPace = false;
  if (done > 0 && releaseDays > 0) perDay = done / releaseDays;
  else if (total > 0) perDay = total / samples.length;
  else {
    perDay = ASSUMED_RATE;
    assumedPace = true;
  }
  return { makeSampler: estimateSampler(perDay), method: 'estimate', assumedPace, perDay, tickets: total };
}

/** Pace of another team, from its own history; an estimate when that history is thin. */
function otherTeamSampler(team: OtherTeam, data: ForecastData, off: DaysOff): SamplerFactory {
  const samples = dailyThroughput(team.historyResolved, data.now, data.historyDays, team.firstResolved, off);
  const total = samples.reduce((s, x) => s + x, 0);
  if (total >= MIN_HISTORY) return historySampler(samples);
  return estimateSampler(total > 0 ? total / samples.length : ASSUMED_RATE);
}

/** Share of a sorted list of finish days that are on or before `index`. */
function shareBy(sorted: number[], index: number): number {
  if (index < 0 || sorted.length === 0) return 0;
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= index) lo = mid + 1;
    else hi = mid;
  }
  return lo / sorted.length;
}

const atShare = (sorted: number[], q: number) => sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];

/** Working-day index of the due date (last working day on or before it), or -1 if before start. */
function dueIndex(start: DayString, due: DayString, off: DaysOff): number {
  return workingDaysBetween(start, addDays(due, 1), off) - 1;
}

export function forecastRelease(data: ForecastData, options: ForecastOptions = {}): Forecast {
  const excluded = options.excludeKeys ?? [];
  const runs = options.runs ?? DEFAULT_RUNS;
  const excludedSet = new Set(excluded);
  const issues = data.issues.filter((i) => !excludedSet.has(i.key));
  const listedDone = issues.filter((i) => i.statusCategory === 'done').length;
  const done = listedDone + data.doneCount;
  const remaining = issues.length - listedDone;

  const daysOff = [...new Set(data.daysOff ?? [])].sort();
  const off: DaysOff = new Set(daysOff);
  const today = toDay(data.now);
  const start = startDay(data.now, off);
  const pace = choosePace({ ...data, issues }, done, today, off);

  const rng = mulberry32(options.seed ?? DEFAULT_SEED);
  const ownFinishes = simulateFinish({ maxDays: HORIZON_DAYS, remaining, runs, rng, makeSampler: pace.makeSampler });

  // Storm fronts: in each run, work waiting on another team can't finish before that team's ticket, plus a day.
  const active = activeBlockers(
    issues.filter((i) => i.statusCategory !== 'done'),
    data.otherTeams ?? [],
  );
  const blockerDays = active.length > 0 ? simulateBlockers(active, runs, rng, (t) => otherTeamSampler(t, data, off), HORIZON_DAYS) : [];
  const byDay = (a: number, b: number) => a - b;
  const finishes = ownFinishes
    .map((own, r) => {
      const last = blockerDays.reduce((m, days) => Math.max(m, days[r] + UNBLOCK_DAYS), own);
      return last < HORIZON_DAYS ? last : Infinity;
    })
    .sort(byDay);
  const unblocked = [...ownFinishes].sort(byDay);

  const chanceBy = (index: number) => (remaining === 0 ? 1 : shareBy(finishes, index));

  const percentile = (q: number): DayString | null => {
    const idx = atShare(finishes, q);
    return Number.isFinite(idx) ? addWorkingDays(start, idx, off) : null;
  };
  const percentileChance = (q: number): number | null => {
    const idx = atShare(finishes, q);
    return Number.isFinite(idx) ? chanceBy(idx) : null;
  };

  const dueDate = data.release.releaseDate;
  const dueIdx = dueDate ? dueIndex(start, dueDate, off) : null;
  const chanceByDue = dueIdx === null ? null : chanceBy(dueIdx);
  const chanceWithoutFronts = dueIdx === null ? null : remaining === 0 ? 1 : shareBy(unblocked, dueIdx);

  const neededIdx = dueIdx === null ? null : dueIdx - UNBLOCK_DAYS;
  const fronts: Front[] = active
    .map(({ team, blocker, blocks }, i) => {
      const days = blockerDays[i].sort(byDay);
      const likely = atShare(days, 0.5);
      return {
        key: blocker.key,
        summary: blocker.summary,
        projectKey: team.projectKey,
        projectName: team.projectName,
        blocks,
        likely: Number.isFinite(likely) ? addWorkingDays(start, likely, off) : null,
        neededBy: neededIdx === null || neededIdx < 0 ? null : addWorkingDays(start, neededIdx, off),
        chanceInTime: neededIdx === null ? null : shareBy(days, neededIdx),
      };
    })
    .sort((a, b) => (a.chanceInTime ?? 2) - (b.chanceInTime ?? 2));

  const p95Idx = atShare(finishes, 0.95);
  // Run the curve a little past the later of the 95% date and the due date. Long
  // curves are thinned to at most MAX_CURVE_POINTS, keeping both of those days exact.
  const lastIdx = Math.min(HORIZON_DAYS, Math.max(Number.isFinite(p95Idx) ? p95Idx : HORIZON_DAYS, dueIdx ?? 0) + 2);
  const step = Math.max(1, Math.ceil(lastIdx / (MAX_CURVE_POINTS - 3)));
  const indices = new Set<number>();
  for (let i = 0; i < lastIdx; i += step) indices.add(i);
  indices.add(lastIdx);
  if (Number.isFinite(p95Idx)) indices.add(p95Idx);
  if (dueIdx !== null && dueIdx >= 0) indices.add(dueIdx);
  const curve: CurvePoint[] = [...indices]
    .sort((a, b) => a - b)
    .map((i) => ({ day: addWorkingDays(start, i, off), index: i, chance: chanceBy(i) }));

  return {
    start,
    total: issues.length + data.doneCount,
    done,
    remaining,
    method: pace.method,
    lowConfidence: pace.method === 'estimate',
    assumedPace: pace.assumedPace,
    throughputPerWeek: pace.perDay * 5,
    historyTickets: pace.tickets,
    historyDaysUsed: Math.round(
      (Date.parse(toDay(data.now)) - Date.parse(historyStart(data.now, data.historyDays, data.firstResolved))) / 86_400_000,
    ),
    dueDate,
    chanceByDue,
    chanceWithoutFronts,
    fronts,
    weather: chanceByDue === null ? null : weatherFor(chanceByDue),
    p5: percentile(0.05),
    p50: percentile(0.5),
    p85: percentile(0.85),
    p95: percentile(0.95),
    p85Chance: percentileChance(0.85),
    p95Chance: percentileChance(0.95),
    curve,
    daysOff,
    chances: Array.from({ length: lastIdx + 1 }, (_, i) => chanceBy(i)),
    risks: assessRisks(issues, data.release, data.now),
    excluded,
    runs,
  };
}
