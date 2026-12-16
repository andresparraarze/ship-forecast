// "Make Friday safe": the fewest tickets to leave out of a release so that its
// forecast turns sunny. For the team's own work, any N tickets buy the same chance,
// so we choose which N by risk, then by work nobody has started. A ticket waiting on
// another team is different: leaving it out also ends the wait, so those go first.
import { forecastRelease, type Forecast } from './forecast';
import { assessRisks } from './risks';
import type { ForecastData, IssueSnapshot } from './types';
import { SUNNY } from './weather';

export { SUNNY };

export interface CutPlan {
  status: 'found' | 'already-sunny' | 'not-enough' | 'no-due-date';
  /** Tickets to leave out, best candidates first. */
  keys: string[];
  before: Forecast;
  /** The forecast without `keys`; null when nothing is cut. */
  after: Forecast | null;
}

export interface CutOptions {
  /** Tickets already left out (a what-if in progress); never suggested again. */
  excludeKeys?: string[];
  /** The most tickets a plan may cut. */
  maxCut?: number;
  target?: number;
}

const numericKey = (key: string) => Number(key.split('-').pop()) || 0;

/** Waiting on another team first; then riskiest; then not started; then most recently added to the release; then newest ticket. */
export function rankCandidates(data: ForecastData, excluded: Set<string>): IssueSnapshot[] {
  const score = new Map(assessRisks(data.issues, data.release, data.now).map((r) => [r.key, r.score]));
  const outside = new Set((data.otherTeams ?? []).flatMap((t) => t.blockers.map((b) => b.key)));
  const waits = (i: IssueSnapshot) => Number(i.blockedBy.some((b) => !b.done && outside.has(b.key)));
  return data.issues
    .filter((i) => i.statusCategory !== 'done' && !excluded.has(i.key))
    .sort(
      (a, b) =>
        waits(b) - waits(a) ||
        (score.get(b.key) ?? 0) - (score.get(a.key) ?? 0) ||
        Number(b.statusCategory === 'new') - Number(a.statusCategory === 'new') ||
        (b.addedToReleaseAt ?? '').localeCompare(a.addedToReleaseAt ?? '') ||
        numericKey(b.key) - numericKey(a.key),
    );
}

export function planScopeCut(data: ForecastData, { excludeKeys = [], maxCut = 5, target = SUNNY }: CutOptions = {}): CutPlan {
  const before = forecastRelease(data, { excludeKeys });
  if (before.chanceByDue === null) return { status: 'no-due-date', keys: [], before, after: null };
  if (before.chanceByDue >= target) return { status: 'already-sunny', keys: [], before, after: null };

  const ranked = rankCandidates(data, new Set(excludeKeys)).map((i) => i.key);
  let keys: string[] = [];
  let after: Forecast | null = null;
  for (let n = 1; n <= Math.min(maxCut, ranked.length); n++) {
    keys = ranked.slice(0, n);
    after = forecastRelease(data, { excludeKeys: [...excludeKeys, ...keys] });
    if ((after.chanceByDue ?? 0) >= target) return { status: 'found', keys, before, after };
  }
  return { status: 'not-enough', keys, before, after };
}
