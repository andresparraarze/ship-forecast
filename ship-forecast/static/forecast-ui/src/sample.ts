// A made-up team, for trying Shipcast on a site with no history yet (a fresh site
// has nothing finished, so the real forecast can only guess). It is built only when
// someone asks for it, relative to today, is labelled as a sample on screen, and is
// never mixed with Jira data. The forecast engine runs on it unchanged.
import { addDays, addWorkingDays, isWorkingDay, startDay, subtractWorkingDays, toDay } from '../../../src/engine/dates';
import { mulberry32 } from '../../../src/engine/rng';
import type { PastTicket, TrackRecordData } from '../../../src/engine/replay';
import type { DayString, ForecastData, IssueSnapshot, OtherTeam, RecentDone, ReleaseInfo } from '../../../src/engine/types';

export const SAMPLE_KEY = 'CHK';

const OPEN = [
  'Saved cards at checkout',
  'Apple Pay button',
  'Address autocomplete',
  'Order summary redesign',
  'Retry failed payments',
  'Gift card balance check',
  'Tax line on receipts',
  'Checkout error messages',
  'Promo code field',
  'Express shipping option',
  'Guest checkout email capture',
  'Payment method icons',
  'Checkout load time budget',
];

const noonOf = (day: DayString) => `${day}T12:00:00.000Z`;

export interface SampleTeam {
  data: ForecastData;
  trackRecord: TrackRecordData;
}

export function sampleTeam(nowIso: string): SampleTeam {
  const rng = mulberry32(20261222);
  const today = toDay(nowIso);
  const start = startDay(nowIso);

  // About two tickets a working day for the last six months, varying from day to day.
  const perDay = new Map<DayString, number>();
  const spread = [0, 1, 1, 2, 2, 2, 3, 3, 4];
  for (let d = addDays(today, -180); d < today; d = addDays(d, 1)) {
    if (isWorkingDay(d)) perDay.set(d, spread[Math.floor(rng() * spread.length)]);
  }
  const resolvedOn = (day: DayString, n: number) => Array.from({ length: n }, () => noonOf(day));
  const projectResolved = [...perDay].flatMap(([d, n]) => resolvedOn(d, n));

  // The release: due in seven working days, started four weeks ago.
  const release: ReleaseInfo = {
    id: 'sample',
    name: 'Spring launch',
    releaseDate: addWorkingDays(start, 7),
    startDate: subtractWorkingDays(start, 20),
    released: false,
  };
  const ago = (n: number) => noonOf(subtractWorkingDays(start, n));
  const issues: IssueSnapshot[] = OPEN.map((summary, i) => ({
    key: `${SAMPLE_KEY}-${121 + i}`,
    summary,
    statusName: i < 5 ? 'In Progress' : 'To Do',
    statusCategory: i < 5 ? 'indeterminate' : 'new',
    assigneeName: ['Ana', 'Ben', 'Chloe', 'Dev', 'Eli'][i % 5],
    created: ago(22),
    updated: ago(1),
    resolved: null,
    blockedBy: [],
    reopenCount: 0,
    addedToReleaseAt: null,
  }));
  // The tickets worth a second look.
  // Platform's ticket became a dependency six working days ago; that's when the storm started forming.
  issues[1] = { ...issues[1], blockedBy: [{ key: 'PLT-48', done: false, linkedAt: ago(6) }] };
  issues[3] = { ...issues[3], updated: ago(8) };
  issues[4] = { ...issues[4], reopenCount: 1, reopenedAt: [ago(3)], assigneeName: null };
  issues[12] = { ...issues[12], created: ago(4), addedToReleaseAt: ago(4) };

  // Finished since the release started: the release's share of what the team did.
  const recentlyDone: RecentDone[] = [];
  for (let k = 1; k <= 20; k++) {
    const day = subtractWorkingDays(start, k);
    for (let j = 0; j < Math.min(1, perDay.get(day) ?? 0); j++) {
      recentlyDone.push({ key: `${SAMPLE_KEY}-${120 - recentlyDone.length}`, created: ago(22), resolved: noonOf(day), addedToReleaseAt: null });
    }
  }

  // Platform: a slower team with work of its own ahead of the ticket this release waits on.
  const platformResolved: string[] = [];
  for (let d = addDays(today, -84); d < today; d = addDays(d, 1)) {
    if (isWorkingDay(d)) platformResolved.push(...resolvedOn(d, [0, 1, 1, 1, 2][Math.floor(rng() * 5)]));
  }
  const platform: OtherTeam = {
    projectKey: 'PLT',
    projectName: 'Platform',
    historyResolved: platformResolved,
    firstResolved: null,
    inProgress: 3,
    blockers: [{ key: 'PLT-48', summary: 'Raise payment API rate limits', statusCategory: 'new', ahead: 3 }],
  };

  const data: ForecastData = {
    release,
    issues,
    doneCount: 24,
    recentlyDone,
    historyResolved: projectResolved.filter((iso) => iso >= noonOf(addDays(today, -84))),
    firstResolved: null,
    historyDays: 84,
    now: nowIso,
    otherTeams: [platform],
  };

  return { data, trackRecord: { releases: [pastRelease('Winter release', 16, 0), pastRelease('Autumn release', 38, 2)], projectResolved, firstResolved: null, historyDays: 84 } };

  /** A finished release due `dueAgo` working days ago; its tickets finish at the team's real daily pace from two weeks out. */
  function pastRelease(name: string, dueAgo: number, addedLater: number): { release: ReleaseInfo; tickets: PastTicket[] } {
    const due = subtractWorkingDays(start, dueAgo);
    const call = subtractWorkingDays(due, 10);
    const tickets: PastTicket[] = [];
    let n = 0;
    const ticket = (created: DayString, resolved: DayString | null) =>
      tickets.push({ key: `${SAMPLE_KEY}-${dueAgo}${n++}`, created: noonOf(created), resolved: resolved && noonOf(resolved) });
    for (let i = 0; i < 12; i++) ticket(subtractWorkingDays(call, 25), subtractWorkingDays(call, 1 + (i % 10)));
    let open = 18 + addedLater;
    for (let d = call; open > 0; d = addWorkingDays(d, 1)) {
      for (let j = 0; j < (perDay.get(d) ?? 2) && open > 0; j++, open--) {
        ticket(tickets.length - 12 < 18 ? subtractWorkingDays(call, 15) : addWorkingDays(call, 2), d);
      }
    }
    return {
      release: { id: `sample-${dueAgo}`, name, releaseDate: due, startDate: subtractWorkingDays(due, 25), released: true },
      tickets,
    };
  }
}
