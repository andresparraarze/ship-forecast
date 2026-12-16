import type { ForecastData, IssueSnapshot, OtherTeam, ReleaseInfo } from '../src/engine/types';

export const NOW = '2026-12-14T12:00:00.000Z'; // Monday

export function issue(key: string, over: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    key,
    summary: `Ticket ${key}`,
    statusName: 'In Progress',
    statusCategory: 'indeterminate',
    assigneeName: 'Sam',
    created: '2026-12-01T09:00:00.000Z',
    updated: '2026-12-13T09:00:00.000Z',
    resolved: null,
    blockedBy: [],
    reopenCount: 0,
    addedToReleaseAt: null,
    ...over,
  };
}

export function release(over: Partial<ReleaseInfo> = {}): ReleaseInfo {
  return { id: '10001', name: 'v2.0 Launch', releaseDate: '2026-12-25', startDate: '2026-12-01', released: false, ...over };
}

/** `perDay` tickets resolved at noon on every working day of the 84 days before NOW. */
export function steadyHistory(perDay: number): string[] {
  const out: string[] = [];
  const end = Date.parse('2026-12-14T00:00:00Z');
  for (let d = 1; d <= 84; d++) {
    const ms = end - d * 86_400_000;
    const dow = new Date(ms).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let i = 0; i < perDay; i++) out.push(new Date(ms + 12 * 3_600_000).toISOString());
  }
  return out;
}

export function data(over: Partial<ForecastData> = {}): ForecastData {
  return { release: release(), issues: [], doneCount: 0, historyResolved: [], historyDays: 84, now: NOW, ...over };
}

/** Another team (project P, "Platform") with a steady pace and the given blockers. */
export function otherTeam(over: Partial<OtherTeam> = {}): OtherTeam {
  return {
    projectKey: 'P',
    projectName: 'Platform',
    historyResolved: steadyHistory(1),
    firstResolved: null,
    inProgress: 0,
    blockers: [],
    ...over,
  };
}
