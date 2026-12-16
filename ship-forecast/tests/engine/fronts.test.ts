import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { data, issue, otherTeam, release, steadyHistory } from '../fixtures';

// NOW is Mon 2026-12-14. Our team finishes 2 tickets a day, so 2 open tickets are
// done by the end of Monday, unless one of them waits on another team.
const blocked = issue('A-1', { blockedBy: [{ key: 'P-7', done: false }] });
const ours = { issues: [blocked, issue('A-2')], historyResolved: steadyHistory(2) };
const p7 = { key: 'P-7', summary: 'Raise API limits', statusCategory: 'new' as const, ahead: 4 };

describe('forecastRelease with work waiting on another team', () => {
  it("plays out the other team's queue: the release can't finish until their ticket is done", () => {
    // Platform does 1 a day; P-7 is 5th in line, done Fri 12-18; A-1 can finish Mon 12-21 at the earliest.
    const f = forecastRelease(data({ ...ours, release: release({ releaseDate: '2026-12-18' }), otherTeams: [otherTeam({ blockers: [p7] })] }));
    expect(f.p50).toBe('2026-12-21');
    expect(f.chanceByDue).toBe(0);
    expect(f.chanceWithoutFronts).toBe(1);
    expect(f.fronts).toEqual([
      {
        key: 'P-7',
        summary: 'Raise API limits',
        projectKey: 'P',
        projectName: 'Platform',
        blocks: ['A-1'],
        likely: '2026-12-18',
        neededBy: '2026-12-17',
        chanceInTime: 0,
      },
    ]);
  });

  it('counts the work the other team already has in progress before a ticket still to do', () => {
    const team = otherTeam({ inProgress: 2, blockers: [{ ...p7, ahead: 0 }] }); // 3rd in line: done Wed 12-16
    const f = forecastRelease(data({ ...ours, release: release({ releaseDate: '2026-12-18' }), otherTeams: [team] }));
    expect(f.fronts[0].likely).toBe('2026-12-16');
    expect(f.p50).toBe('2026-12-17');
    expect(f.chanceByDue).toBe(1);
  });

  it('gives a ticket already in progress an even chance of being any of the work in progress', () => {
    // Done on day 0, 1 or 2 equally; A-1 then needs a day, so by Wed 12-16 two runs in three make it.
    const team = otherTeam({ inProgress: 3, blockers: [{ ...p7, statusCategory: 'indeterminate', ahead: 0 }] });
    const f = forecastRelease(data({ ...ours, release: release({ releaseDate: '2026-12-16' }), otherTeams: [team] }));
    expect(f.chanceByDue!).toBeCloseTo(2 / 3, 1);
    expect(f.fronts[0].chanceInTime!).toBeCloseTo(2 / 3, 1);
  });

  it('drops the front when the waiting ticket is left out of the release', () => {
    const f = forecastRelease(
      data({ ...ours, release: release({ releaseDate: '2026-12-18' }), otherTeams: [otherTeam({ blockers: [p7] })] }),
      { excludeKeys: ['A-1'] },
    );
    expect(f.fronts).toEqual([]);
    expect(f.chanceByDue).toBe(1);
  });

  it('ignores blockers that are done or that the person cannot see', () => {
    const done = issue('A-1', { blockedBy: [{ key: 'P-7', done: true }, { key: 'Q-1', done: false }] });
    const f = forecastRelease(
      data({ issues: [done], historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-18' }), otherTeams: [otherTeam({ blockers: [p7] })] }),
    );
    expect(f.fronts).toEqual([]);
    expect(f.chanceByDue).toBe(1);
    expect(f.risks[0].signals[0].code).toBe('blocked'); // still flagged, just not simulated
  });

  it('has no fronts, and the same chance either way, when nothing waits on another team', () => {
    const f = forecastRelease(data({ ...ours, release: release({ releaseDate: '2026-12-18' }) }));
    expect(f.fronts).toEqual([]);
    expect(f.chanceWithoutFronts).toBe(f.chanceByDue);
  });
});
