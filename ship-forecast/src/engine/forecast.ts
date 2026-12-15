// The forecast for one release: chance of shipping by the due date, likely
// finish dates, the chance-by-date curve and the ranked risks.
// Pure function of its inputs, so the browser can re-run it instantly for what-ifs.

import { addDays, addWorkingDays, startDay, toDay, workingDaysBetween } from './dates';
import { estimateSampler, historySampler, simulateFinish, type SamplerFactory } from './montecarlo';
import { mulberry32 } from './rng';
import { assessRisks, type IssueRisk } from './risks';
import { dailyThroughput, historyStart } from './throughput';
import type { DayString, ForecastData } from './types';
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
  /** Calendar days of history the pace was measured over (shorter for a young project). */
  historyDaysUsed: number;
  dueDate: DayString | null;
  chanceByDue: number | null;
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
}

function choosePace(data: ForecastData, done: number, today: DayString): Pace {
  const samples = dailyThroughput(data.historyResolved, data.now, data.historyDays, data.firstResolved);
  const total = samples.reduce((s, x) => s + x, 0);
  if (total >= MIN_HISTORY) {
    return { makeSampler: historySampler(samples), method: 'history', assumedPace: false, perDay: total / samples.length };
  }

  // Thin history: prefer the release's own pace, then whatever project history exists.
  const releaseStart =
    data.release.startDate ?? data.issues.map((i) => toDay(i.created)).sort()[0] ?? today;
  const releaseDays = workingDaysBetween(releaseStart, today);
  let perDay: number;
  let assumedPace = false;
  if (done > 0 && releaseDays > 0) perDay = done / releaseDays;
  else if (total > 0) perDay = total / samples.length;
  else {
    perDay = ASSUMED_RATE;
    assumedPace = true;
  }
  return { makeSampler: estimateSampler(perDay), method: 'estimate', assumedPace, perDay };
}

/** Working-day index of the due date (last working day on or before it), or -1 if before start. */
function dueIndex(start: DayString, due: DayString): number {
  return workingDaysBetween(start, addDays(due, 1)) - 1;
}

export function forecastRelease(data: ForecastData, options: ForecastOptions = {}): Forecast {
  const excluded = options.excludeKeys ?? [];
  const runs = options.runs ?? DEFAULT_RUNS;
  const excludedSet = new Set(excluded);
  const issues = data.issues.filter((i) => !excludedSet.has(i.key));
  const listedDone = issues.filter((i) => i.statusCategory === 'done').length;
  const done = listedDone + data.doneCount;
  const remaining = issues.length - listedDone;

  const today = toDay(data.now);
  const start = startDay(data.now);
  const pace = choosePace({ ...data, issues }, done, today);

  const finishes = simulateFinish({
    maxDays: HORIZON_DAYS,
    remaining,
    runs,
    rng: mulberry32(options.seed ?? DEFAULT_SEED),
    makeSampler: pace.makeSampler,
  }).sort((a, b) => a - b);

  const chanceBy = (index: number) => {
    if (remaining === 0) return 1;
    if (index < 0) return 0;
    // finishes is sorted: count of runs finishing on or before `index`.
    let lo = 0;
    let hi = finishes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (finishes[mid] <= index) lo = mid + 1;
      else hi = mid;
    }
    return lo / finishes.length;
  };

  const percentile = (q: number): DayString | null => {
    const idx = finishes[Math.max(0, Math.ceil(q * finishes.length) - 1)];
    return Number.isFinite(idx) ? addWorkingDays(start, idx) : null;
  };
  const percentileChance = (q: number): number | null => {
    const idx = finishes[Math.max(0, Math.ceil(q * finishes.length) - 1)];
    return Number.isFinite(idx) ? chanceBy(idx) : null;
  };

  const dueDate = data.release.releaseDate;
  const dueIdx = dueDate ? dueIndex(start, dueDate) : null;
  const chanceByDue = dueIdx === null ? null : chanceBy(dueIdx);

  const p95Idx = finishes[Math.max(0, Math.ceil(0.95 * finishes.length) - 1)];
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
    .map((i) => ({ day: addWorkingDays(start, i), index: i, chance: chanceBy(i) }));

  return {
    start,
    total: issues.length + data.doneCount,
    done,
    remaining,
    method: pace.method,
    lowConfidence: pace.method === 'estimate',
    assumedPace: pace.assumedPace,
    throughputPerWeek: pace.perDay * 5,
    historyDaysUsed: Math.round(
      (Date.parse(toDay(data.now)) - Date.parse(historyStart(data.now, data.historyDays, data.firstResolved))) / 86_400_000,
    ),
    dueDate,
    chanceByDue,
    weather: chanceByDue === null ? null : weatherFor(chanceByDue),
    p5: percentile(0.05),
    p50: percentile(0.5),
    p85: percentile(0.85),
    p95: percentile(0.95),
    p85Chance: percentileChance(0.85),
    p95Chance: percentileChance(0.95),
    curve,
    chances: Array.from({ length: lastIdx + 1 }, (_, i) => chanceBy(i)),
    risks: assessRisks(issues, data.release, data.now),
    excluded,
    runs,
  };
}
