// A made-up portfolio for the portfolio map on a site with fewer than two releases
// to show: four teams, two of them waiting on another. Built on request, relative to
// today, labelled as a sample on screen, never mixed with Jira data.
import { addDays, addWorkingDays, isWorkingDay, startDay, subtractWorkingDays, toDay } from '../../../src/engine/dates';
import { forecastRelease } from '../../../src/engine/forecast';
import type { PortfolioRelease } from '../../../src/engine/portfolio';
import { mulberry32 } from '../../../src/engine/rng';
import type { DayString, ForecastData, IssueSnapshot, OtherTeam } from '../../../src/engine/types';
import { sampleTeam } from './sample';

/** The map needs at least two releases to say anything; below that it offers the sample. */
export const shouldOfferSample = (count: number) => count < 2;

const noonOf = (day: DayString) => `${day}T12:00:00.000Z`;

interface Team {
  key: string;
  name: string;
  release: string;
  /** Open tickets in the release. */
  open: number;
  /** Working days from today to the due date. */
  dueIn: number;
  /** Tickets finished per working day, picked at random from this list. */
  pace: number[];
  seed: number;
}

/** A team's last 84 days of finished tickets. */
function history(today: DayString, pace: number[], seed: number): string[] {
  const rng = mulberry32(seed);
  const out: string[] = [];
  for (let d = addDays(today, -84); d < today; d = addDays(d, 1)) {
    if (!isWorkingDay(d)) continue;
    const n = pace[Math.floor(rng() * pace.length)];
    for (let i = 0; i < n; i++) out.push(noonOf(d));
  }
  return out;
}

function teamData(t: Team, nowIso: string, extra: Partial<ForecastData> = {}): ForecastData {
  const today = toDay(nowIso);
  const start = startDay(nowIso);
  const ago = (n: number) => noonOf(subtractWorkingDays(start, n));
  const issues: IssueSnapshot[] = Array.from({ length: t.open }, (_, i) => ({
    key: `${t.key}-${40 + i}`,
    summary: `${t.release} work ${i + 1}`,
    statusName: i < 3 ? 'In Progress' : 'To Do',
    statusCategory: i < 3 ? 'indeterminate' : 'new',
    assigneeName: 'Sam',
    created: ago(15),
    updated: ago(1),
    resolved: null,
    blockedBy: [],
    reopenCount: 0,
    addedToReleaseAt: null,
  }));
  return {
    release: { id: `sample-${t.key}`, name: t.release, releaseDate: addWorkingDays(start, t.dueIn), startDate: subtractWorkingDays(start, 15), released: false },
    issues,
    doneCount: 10,
    historyResolved: history(today, t.pace, t.seed),
    firstResolved: null,
    historyDays: 84,
    now: nowIso,
    ...extra,
  };
}

const PLATFORM: Team = { key: 'PLT', name: 'Platform', release: 'Infra hardening', open: 13, dueIn: 10, pace: [0, 1, 1, 2, 2], seed: 11 };
const MOBILE: Team = { key: 'MOB', name: 'Mobile', release: 'App 5.0', open: 21, dueIn: 14, pace: [1, 1, 2, 2, 3], seed: 12 };
const DATA: Team = { key: 'DATA', name: 'Data', release: 'Pipelines Q1', open: 22, dueIn: 20, pace: [0, 1, 1, 2, 2, 3], seed: 13 };

export function samplePortfolio(nowIso: string): PortfolioRelease[] {
  const checkout = sampleTeam(nowIso).data;
  const start = startDay(nowIso);

  // Mobile's release waits on one of Data's tickets; Data is likely to get to it in time.
  const data = teamData(DATA, nowIso);
  const dataTeam: OtherTeam = {
    projectKey: DATA.key,
    projectName: DATA.name,
    historyResolved: data.historyResolved,
    firstResolved: null,
    inProgress: 3,
    blockers: [{ key: 'DATA-12', summary: 'Publish the events schema', statusCategory: 'indeterminate', ahead: 1 }],
  };
  const mobile = teamData(MOBILE, nowIso, { otherTeams: [dataTeam] });
  mobile.issues[5] = { ...mobile.issues[5], blockedBy: [{ key: 'DATA-12', done: false, linkedAt: noonOf(subtractWorkingDays(start, 4)) }] };

  const items: [string, string, ForecastData][] = [
    ['CHK', 'Checkout', checkout],
    [PLATFORM.key, PLATFORM.name, teamData(PLATFORM, nowIso)],
    [MOBILE.key, MOBILE.name, mobile],
    [DATA.key, DATA.name, data],
  ];
  return items.map(([projectKey, projectName, d]) => ({ projectKey, projectName, release: d.release, forecast: forecastRelease(d) }));
}
