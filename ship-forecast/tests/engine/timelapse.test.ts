import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { breakdownStart, rebuildAt, replayKey, timelapse, timelineEvents, whatMoved, type Frame } from '../../src/engine/timelapse';
import { changeSince } from '../../src/engine/warning';
import type { ForecastData, RecentDone } from '../../src/engine/types';
import { data, issue, NOW, otherTeam, release, steadyHistory } from '../fixtures';

// NOW is Mon 2026-12-14.
const open = (n: number, prefix: string, over = {}) => Array.from({ length: n }, (_, i) => issue(`${prefix}-${i + 1}`, over));
const done = (key: string, resolved: string, over: Partial<RecentDone> = {}): RecentDone => ({
  key,
  created: '2026-11-20T09:00:00.000Z',
  resolved,
  addedToReleaseAt: null,
  ...over,
});

const base = (over: Partial<ForecastData> = {}) =>
  data({
    historyResolved: steadyHistory(2),
    release: release({ releaseDate: '2026-12-25', startDate: '2026-11-30' }),
    issues: open(14, 'A', { created: '2026-11-20T09:00:00.000Z' }),
    ...over,
  });

describe('rebuildAt', () => {
  it('rebuildAt matches the storm warning', () => {
    const d = base({ issues: [...open(10, 'A'), ...open(8, 'NEW', { addedToReleaseAt: '2026-12-10T10:00:00.000Z' })] });
    const c = changeSince(d, forecastRelease(d))!;
    expect(forecastRelease(rebuildAt(d, c.since)!).chanceByDue).toBe(c.before);
  });
});

describe('timelapse', () => {
  it('one frame per working day ending today', () => {
    const d = base();
    const frames = timelapse(d);
    expect(frames).toHaveLength(11);
    expect(frames[0].day).toBe('2026-11-30');
    expect(frames.at(-1)!.day).toBe('2026-12-14');
    expect(frames.at(-1)!.chance).toBe(forecastRelease(d).chanceByDue);
  });

  it('measures today with at most 84 days of pace even when given more history', () => {
    const d = base();
    const longer = { ...d, historyDays: 140 };
    expect(timelapse(longer).at(-1)!.chance).toBe(forecastRelease(d).chanceByDue);
    expect(whatMoved(longer, '2026-11-30').to).toBe(forecastRelease(d).chanceByDue);
  });

  it('caps the replay at 40 working days', () => {
    const d = base({ release: release({ releaseDate: '2026-12-25', startDate: null }), issues: open(14, 'A', { created: '2026-09-01T09:00:00.000Z' }) });
    expect(timelapse(d)).toHaveLength(41);
  });

  it('returns no frames without a future due date', () => {
    expect(timelapse(base({ release: release({ releaseDate: '2026-12-13', startDate: '2026-11-30' }) }))).toEqual([]);
    expect(timelapse(base({ release: release({ releaseDate: null, startDate: '2026-11-30' }) }))).toEqual([]);
  });

  it('ignores blockers before they were linked', () => {
    const linked = { key: 'P-1', done: false, linkedAt: `${NOW.slice(0, 10)}T09:00:00.000Z` };
    const early = { created: '2026-11-20T09:00:00.000Z' };
    const issues = open(6, 'A', early).map((i) => ({ ...i, blockedBy: [linked] }));
    const team = otherTeam({ blockers: [{ key: 'P-1', summary: 'Rate limits', statusCategory: 'new', ahead: 40 }] });
    const withTeam = base({ issues, otherTeams: [team] });
    const without = base({ issues: open(6, 'A', early) });
    const a = timelapse(withTeam);
    const b = timelapse(without);
    expect(a.slice(0, -1).map((f) => f.chance)).toEqual(b.slice(0, -1).map((f) => f.chance));
    expect(a.at(-1)!.chance).toBeLessThan(b.at(-1)!.chance);
    const moved = whatMoved(withTeam, '2026-11-30');
    const other = moved.moves.find((m) => m.label === 'Other teams');
    expect(other?.points).toBeLessThan(0);
  });
});

describe('timelineEvents', () => {
  it('events list added, finished, reopened and waiting', () => {
    const d = base({
      issues: [
        issue('A-1', { addedToReleaseAt: '2026-12-08T10:00:00.000Z' }),
        issue('A-2', { reopenedAt: ['2026-12-09T10:00:00.000Z'] }),
        issue('A-3', { blockedBy: [{ key: 'P-1', done: false, linkedAt: '2026-12-10T10:00:00.000Z' }] }),
        issue('A-4'),
      ],
      recentlyDone: [done('D-1', '2026-12-03T15:00:00.000Z'), done('D-2', '2026-12-03T16:00:00.000Z')],
    });
    const ev = timelineEvents(d, '2026-11-30');
    expect(ev).toEqual([
      { day: '2026-12-03', kind: 'finished', keys: ['D-1', 'D-2'] },
      { day: '2026-12-08', kind: 'added', keys: ['A-1'] },
      { day: '2026-12-09', kind: 'reopened', keys: ['A-2'] },
      { day: '2026-12-10', kind: 'waiting', keys: ['P-1'] },
    ]);
  });
});

describe('whatMoved', () => {
  it('moves add up', () => {
    const d = base({
      historyResolved: steadyHistory(2).filter((iso) => iso < '2026-12-07'),
      issues: [...open(10, 'A', { created: '2026-11-20T09:00:00.000Z' }), ...open(6, 'NEW', { addedToReleaseAt: '2026-12-09T10:00:00.000Z' })],
      recentlyDone: [done('D-1', '2026-12-02T15:00:00.000Z'), done('D-2', '2026-12-03T15:00:00.000Z')],
    });
    const m = whatMoved(d, '2026-11-30');
    const sum = m.moves.reduce((s, x) => s + x.points, 0);
    expect(Math.abs(m.from * 100 + sum - m.to * 100)).toBeLessThanOrEqual(2);
    expect(m.moves.map((x) => x.label)).toContain('Work added');
    expect(m.moves.find((x) => x.label === 'Work added')!.points).toBeLessThan(0);
  });

  it('counts work finished before time passing, so time only weighs the work left', () => {
    // 30 open at the start, 25 finished since: today 5 left with plenty of time.
    const recentlyDone = Array.from({ length: 25 }, (_, i) => done(`D-${i + 1}`, '2026-12-0' + (1 + (i % 4)) + 'T15:00:00.000Z'));
    const d = base({ issues: open(5, 'A', { created: '2026-11-20T09:00:00.000Z' }), recentlyDone });
    const m = whatMoved(d, '2026-11-30');
    expect(m.moves.map((x) => x.label)[0]).not.toBe('Time passing');
    const passing = m.moves.find((x) => x.label === 'Time passing');
    expect(Math.abs(passing?.points ?? 0)).toBeLessThan(20);
  });
});

describe('breakdownStart', () => {
  const fr = (day: string, chance: number): Frame => ({ day, chance, weather: chance >= 0.75 ? 'sunny' : chance >= 0.5 ? 'cloudy' : 'storm', p50: null });
  it('explains the drop since the release was last sunny', () => {
    expect(breakdownStart([fr('2026-12-01', 1), fr('2026-12-02', 0.9), fr('2026-12-03', 0.6), fr('2026-12-04', 0.2)])).toBe('2026-12-02');
  });
  it('starts at the first day when it is sunny now or never was', () => {
    expect(breakdownStart([fr('2026-12-01', 0.6), fr('2026-12-02', 0.9)])).toBe('2026-12-01');
    expect(breakdownStart([fr('2026-12-01', 0.4), fr('2026-12-02', 0.3)])).toBe('2026-12-01');
  });
});

describe('replayKey', () => {
  const d = data({ issues: [issue('A-1'), issue('A-2', { blockedBy: [{ key: 'P-1', done: false }] })] });
  it('stays the same for a fresh copy of the same data', () => {
    expect(replayKey(structuredClone(d))).toBe(replayKey(d));
  });
  it('changes when a ticket leaves the release, finishes, a wait ends, or the day turns', () => {
    const k = replayKey(d);
    expect(replayKey({ ...d, issues: [d.issues[1]] })).not.toBe(k);
    expect(replayKey({ ...d, issues: [{ ...d.issues[0], statusCategory: 'done' }, d.issues[1]] })).not.toBe(k);
    expect(replayKey({ ...d, issues: [d.issues[0], { ...d.issues[1], blockedBy: [{ key: 'P-1', done: true }] }] })).not.toBe(k);
    expect(replayKey({ ...d, now: '2026-12-15T12:00:00.000Z' })).not.toBe(k);
  });
});
