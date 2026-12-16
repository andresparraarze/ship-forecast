// Storm fronts: release work that waits on another team's ticket.
//
// Most forecasts treat a ticket blocked by another team as just "blocked". Here the
// other team is forecast too, from its own finishing pace and its own queue: work it
// already has in progress first, then its To Do tickets in backlog order. In each
// simulated future the blocked ticket can only be finished a working day after the
// other team finishes the blocker, so the release waits for the slower of the two.
import type { Rng } from './rng';
import type { SamplerFactory } from './montecarlo';
import type { DayString, IssueSnapshot, OtherTeam, OutsideBlocker } from './types';

/** Working days the blocked ticket still needs after its blocker is done. */
export const UNBLOCK_DAYS = 1;

export interface Front {
  /** The other team's ticket. */
  key: string;
  summary: string;
  projectKey: string;
  projectName: string;
  /** Release tickets waiting on it. */
  blocks: string[];
  /** The day the other team most likely finishes it; null if not within the simulated year. */
  likely: DayString | null;
  /** The last day it can be finished for the blocked work to still make the due date; null without a due date. */
  neededBy: DayString | null;
  /** Chance (0–1) the other team finishes it by `neededBy`. */
  chanceInTime: number | null;
}

export interface ActiveBlocker {
  team: OtherTeam;
  blocker: OutsideBlocker;
  /** Release tickets (open, not left out) waiting on it. */
  blocks: string[];
}

/** Other teams' tickets that unfinished release tickets wait on, grouped by team in the teams' order. */
export function activeBlockers(open: IssueSnapshot[], teams: OtherTeam[]): ActiveBlocker[] {
  const waiting = new Map<string, string[]>();
  for (const issue of open) {
    for (const b of issue.blockedBy) if (!b.done) waiting.set(b.key, [...(waiting.get(b.key) ?? []), issue.key]);
  }
  return teams.flatMap((team) =>
    team.blockers.filter((b) => waiting.has(b.key)).map((blocker) => ({ team, blocker, blocks: waiting.get(blocker.key)! })),
  );
}

/**
 * For each active blocker, the working-day index (0 = first day) on which its team
 * finishes it in each run; Infinity when not within `maxDays`. Teams draw from their
 * own pace (`samplerFor`), one simulated queue per team per run.
 */
export function simulateBlockers(
  active: ActiveBlocker[],
  runs: number,
  rng: Rng,
  samplerFor: (team: OtherTeam) => SamplerFactory,
  maxDays: number,
): number[][] {
  const days = active.map(() => new Array<number>(runs).fill(Infinity));
  const teams = [...new Set(active.map((a) => a.team))];
  const factories = new Map(teams.map((t) => [t, samplerFor(t)]));
  for (let r = 0; r < runs; r++) {
    for (const team of teams) {
      const mine = active.map((a, i) => ({ a, i })).filter(({ a }) => a.team === team);
      // Place in the queue: somewhere in the work in progress, or after it and the To Do tickets ranked above.
      const place = mine.map(({ a }) =>
        a.blocker.statusCategory === 'indeterminate'
          ? 1 + Math.floor(rng() * Math.max(1, team.inProgress))
          : team.inProgress + a.blocker.ahead + 1,
      );
      const last = Math.max(...place);
      const next = factories.get(team)!(rng);
      let done = 0;
      for (let day = 0; day < maxDays && done < last; day++) {
        const before = done;
        done += next();
        mine.forEach(({ i }, k) => {
          if (place[k] > before && place[k] <= done) days[i][r] = day;
        });
      }
    }
  }
  return days;
}
