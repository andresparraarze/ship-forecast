import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { describeChange } from '../../src/engine/narrate';
import { changeSince, type RecentDone } from '../../src/engine/warning';
import type { ForecastData } from '../../src/engine/types';
import { data, issue, otherTeam, release, steadyHistory } from '../fixtures';

// NOW is Mon 2026-12-14; "a week ago" is Mon 2026-12-07 (5 working days back).
const open = (n: number, prefix: string, over = {}) =>
  Array.from({ length: n }, (_, i) => issue(`${prefix}-${i + 1}`, over));

const change = (d: ForecastData) => changeSince(d, forecastRelease(d));

const done = (key: string, resolved: string): RecentDone => ({
  key,
  created: '2026-12-01T09:00:00.000Z',
  resolved,
  addedToReleaseAt: null,
});

describe('changeSince', () => {
  it('raises a storm warning when tickets added this week sink the chance, and names them', () => {
    // 2 a day. Due Fri 12-25: 10 working days left now (room for 20), 15 a week ago (room for 30).
    const d = data({
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2026-12-25', startDate: '2026-12-01' }),
      issues: [...open(16, 'OLD'), ...open(8, 'NEW', { addedToReleaseAt: '2026-12-10T10:00:00.000Z' })],
    });
    const c = change(d)!;
    expect(c.since).toBe('2026-12-07');
    expect([c.before, c.now]).toEqual([1, 0]);
    expect(c.warning).toBe(true);
    expect(c.added).toEqual(['NEW-1', 'NEW-2', 'NEW-3', 'NEW-4', 'NEW-5', 'NEW-6', 'NEW-7', 'NEW-8']);
    expect(c.finished).toBe(0);
  });

  it('counts tickets finished since then as open back then, so progress is not mistaken for a drop', () => {
    const recentlyDone = Array.from({ length: 10 }, (_, i) => done(`D-${i + 1}`, '2026-12-09T15:00:00.000Z'));
    const d = data({
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2026-12-25', startDate: '2026-12-01' }),
      issues: open(10, 'A'),
      recentlyDone,
    });
    const c = change(d)!;
    expect(c.finished).toBe(10);
    expect([c.before, c.now]).toEqual([1, 1]);
    expect(c.warning).toBe(false);
  });

  it('notices the pace slipping', () => {
    // 2 a day until a week ago, then nothing at all.
    const history = steadyHistory(2).filter((iso) => iso < '2026-12-07');
    const d = data({
      historyResolved: history,
      release: release({ releaseDate: '2026-12-25', startDate: '2026-11-01' }),
      issues: open(12, 'A'),
    });
    const c = change(d)!;
    expect(c.paceBefore).toBeCloseTo(10, 0);
    expect(c.paceNow).toBeLessThan(c.paceBefore);
  });

  it('has nothing to compare when the release started after last week, or has no due date', () => {
    const base = { historyResolved: steadyHistory(2), issues: open(5, 'A') };
    expect(change(data({ ...base, release: release({ startDate: '2026-12-10' }) }))).toBeNull();
    expect(change(data({ ...base, release: release({ releaseDate: null }) }))).toBeNull();
  });
});

describe('describeChange', () => {
  const base = { since: '2026-12-07', added: [] as string[], finished: 0, paceBefore: 10, paceNow: 10, remaining: 12 };

  it('words a storm warning with its causes', () => {
    expect(
      describeChange({ ...base, before: 0.8, now: 0.41, warning: true, added: ['PAY-170', 'PAY-171'], paceNow: 6 }, 'v2.0 Launch'),
    ).toBe(
      'Storm warning: the chance v2.0 Launch ships on time fell from 80% to 41% since Mon, Dec 7. ' +
        'Since then, 2 tickets were added (PAY-170 and PAY-171) and the pace slipped from 10.0 to 6.0 tickets a week.',
    );
  });

  it('names at most four added tickets', () => {
    const added = ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6'];
    expect(describeChange({ ...base, before: 0.9, now: 0.3, warning: true, added }, 'v2')).toContain(
      '6 tickets were added (A-1, A-2, A-3, A-4 and 2 more)',
    );
  });

  it('falls back to the work still open when nothing was added and the pace held', () => {
    expect(describeChange({ ...base, before: 0.9, now: 0.6, warning: true }, 'v2')).toBe(
      'Storm warning: the chance v2 ships on time fell from 90% to 60% since Mon, Dec 7. ' +
        'Nothing was added and the pace held, but 12 tickets are still open as the due date gets closer.',
    );
  });

  it('is a quiet note when the chance rose or barely moved', () => {
    expect(describeChange({ ...base, before: 0.4, now: 0.76, warning: false }, 'v2')).toBe('Up from 40% on Mon, Dec 7.');
    expect(describeChange({ ...base, before: 0.6, now: 0.5, warning: false }, 'v2')).toBe('Down from 60% on Mon, Dec 7.');
    expect(describeChange({ ...base, before: 0.76, now: 0.78, warning: false }, 'v2')).toBe('About the same as on Mon, Dec 7 (76%).');
  });
});

describe('a new wait on another team', () => {
  const waitingSince = (linkedAt: string) =>
    data({
      issues: [issue('A-1', { created: '2026-11-01T09:00:00.000Z', blockedBy: [{ key: 'P-7', done: false, linkedAt }] })],
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2026-12-18', startDate: '2026-11-01' }),
      otherTeams: [otherTeam({ blockers: [{ key: 'P-7', summary: 'Raise API limits', statusCategory: 'new', ahead: 9 }] })],
    });

  it('is reported when the link was made in the last week, and not when it is older', () => {
    const fresh = waitingSince(data({}).now);
    expect(change(fresh)).toMatchObject({ warning: true, waits: [{ key: 'A-1', on: 'P-7' }] });
    expect(change(waitingSince('2026-11-02T09:00:00.000Z'))!.waits).toEqual([]);
  });

  it('comes first among the causes', () => {
    const c = { since: '2026-12-07', before: 0.8, now: 0.4, warning: true, paceBefore: 10, paceNow: 6, remaining: 12 };
    expect(describeChange({ ...c, added: ['A-9'], waits: [{ key: 'A-1', on: 'P-7' }] }, 'v2')).toContain(
      "Since then, A-1 started waiting on another team's P-7, 1 ticket was added (A-9) and the pace slipped",
    );
    expect(describeChange({ ...c, paceNow: 10, added: [], waits: [{ key: 'A-1', on: 'P-7' }] }, 'v2')).toMatch(/Since then, A-1 started waiting on another team's P-7\.$/);
  });
});

describe('changeSince with days off', () => {
  it('looks back five working days, skipping days off', () => {
    const d = data({
      now: '2026-12-21T12:00:00.000Z',
      daysOff: ['2026-12-17', '2026-12-18'],
      issues: [issue('A-1', { created: '2026-11-01T09:00:00.000Z' })],
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2027-01-29', startDate: '2026-11-01' }),
    });
    expect(changeSince(d, forecastRelease(d))!.since).toBe('2026-12-10');
  });
});

describe('changeSince with work waiting on another team', () => {
  it('rebuilds last week with the same wait, so the wait alone is no storm warning', () => {
    const d = data({
      issues: [issue('A-1', { created: '2026-11-01T09:00:00.000Z', blockedBy: [{ key: 'P-7', done: false }] }), issue('A-2', { created: '2026-11-01T09:00:00.000Z' })],
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2026-12-18', startDate: '2026-11-01' }),
      otherTeams: [otherTeam({ blockers: [{ key: 'P-7', summary: 'Raise API limits', statusCategory: 'new', ahead: 4 }] })],
    });
    const c = changeSince(d, forecastRelease(d))!;
    expect(c.before).toBeLessThan(0.5);
    expect(c.warning).toBe(false);
  });
});
