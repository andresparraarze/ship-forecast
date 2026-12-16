import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { addWorkingDays } from '../../src/engine/dates';
import { data, issue, release, steadyHistory } from '../fixtures';

const open = (n: number, prefix = 'A') => Array.from({ length: n }, (_, i) => issue(`${prefix}-${i + 1}`));

/** A noisy but fixed history: alternating 0..4 tickets a day (mean 2). */
function noisyHistory(): string[] {
  const steady = steadyHistory(4);
  // Keep a varying subset per day so the samples are not constant.
  const byDay = new Map<string, string[]>();
  for (const iso of steady) byDay.set(iso.slice(0, 10), [...(byDay.get(iso.slice(0, 10)) ?? []), iso]);
  return [...byDay.values()].flatMap((list, i) => list.slice(0, i % 5));
}

describe('forecastRelease', () => {
  it("gives the real chance of being done by the 85% and 95% days, the same number the day-by-day chances show", () => {
    const f = forecastRelease(data({ issues: open(40), historyResolved: noisyHistory(), release: release({ releaseDate: '2027-01-29' }) }));
    const chanceOn = (day: string) => f.chances[f.chances.findIndex((_, i) => addWorkingDays(f.start, i) === day)];
    expect(f.p85Chance).toBe(chanceOn(f.p85!));
    expect(f.p95Chance).toBe(chanceOn(f.p95!));
    expect(f.p85Chance!).toBeGreaterThanOrEqual(0.85);
    expect(f.p95Chance!).toBeGreaterThanOrEqual(0.95);
  });

  it('is certain when steady throughput clearly finishes before the due date', () => {
    // 2/day, 10 open, starting Mon 12-14 -> done Fri 12-18.
    const f = forecastRelease(data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-18' }) }));
    expect(f.method).toBe('history');
    expect(f.lowConfidence).toBe(false);
    expect(f.chanceByDue).toBe(1);
    expect(f.weather).toBe('sunny');
    expect([f.p50, f.p85, f.p95]).toEqual(['2026-12-18', '2026-12-18', '2026-12-18']);
    expect(f.throughputPerWeek).toBeCloseTo(10, 0);
  });

  it('is zero when steady throughput clearly misses the due date', () => {
    const f = forecastRelease(data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-17' }) }));
    expect(f.chanceByDue).toBe(0);
    expect(f.weather).toBe('storm');
  });

  it('counts only unfinished tickets as remaining', () => {
    const issues = [...open(3), issue('D-1', { statusCategory: 'done' })];
    const f = forecastRelease(data({ issues, historyResolved: steadyHistory(2) }));
    expect([f.total, f.done, f.remaining]).toEqual([4, 1, 3]);
  });

  it('adds finished tickets that are only reported as a count', () => {
    const f = forecastRelease(data({ issues: open(3), doneCount: 40, historyResolved: steadyHistory(2) }));
    expect([f.total, f.done, f.remaining]).toEqual([43, 40, 3]);
  });

  it('gives a partial, reproducible chance with noisy history', () => {
    const input = data({ issues: open(18), historyResolved: noisyHistory(), release: release({ releaseDate: '2026-12-25' }) });
    const a = forecastRelease(input, { seed: 9 });
    const b = forecastRelease(input, { seed: 9 });
    expect(a.chanceByDue).toBe(b.chanceByDue);
    expect(a.chanceByDue!).toBeGreaterThan(0);
    expect(a.chanceByDue!).toBeLessThan(1);
    expect(a.p50! <= a.p85! && a.p85! <= a.p95!).toBe(true);
  });

  it('cutting scope raises the chance and drops the cut tickets from the risks', () => {
    const issues = [...open(16), issue('R-1', { assigneeName: null }), issue('R-2', { assigneeName: null })];
    const input = data({ issues, historyResolved: noisyHistory(), release: release({ releaseDate: '2026-12-23' }) });
    const before = forecastRelease(input, { seed: 4 });
    const after = forecastRelease(input, { seed: 4, excludeKeys: ['R-1', 'R-2', 'A-1', 'A-2'] });
    expect(after.remaining).toBe(before.remaining - 4);
    expect(after.chanceByDue!).toBeGreaterThan(before.chanceByDue!);
    expect(after.risks.map((r) => r.key)).not.toContain('R-1');
    expect(after.excluded).toEqual(['R-1', 'R-2', 'A-1', 'A-2']);
  });

  it('has a chance-by-date curve that never goes down and reaches the p95 date', () => {
    const f = forecastRelease(data({ issues: open(18), historyResolved: noisyHistory() }), { seed: 2 });
    const chances = f.curve.map((p) => p.chance);
    for (let i = 1; i < chances.length; i++) expect(chances[i]).toBeGreaterThanOrEqual(chances[i - 1]);
    expect(f.curve.some((p) => p.day === f.p95)).toBe(true);
    expect(f.curve[0].day).toBe('2026-12-14');
    expect(f.curve.map((p) => p.index)).toEqual(f.curve.map((_, i) => i));
  });

  it('spreads a long curve over at most 60 points, still reaching the p95 date and including the due date', () => {
    const input = data({ issues: open(150), historyResolved: steadyHistory(1), release: release({ releaseDate: "2027-03-05" }) });
    const f = forecastRelease(input, { seed: 3 });
    expect(f.curve.length).toBeLessThanOrEqual(60);
    expect(f.curve.some((p) => p.day === f.p95)).toBe(true);
    const due = f.curve.find((p) => p.day === '2027-03-05');
    expect(due?.chance).toBe(f.chanceByDue);
    expect(f.curve[f.curve.length - 1].chance).toBeGreaterThan(0.95);
    const idx = f.curve.map((p) => p.index);
    for (let i = 1; i < idx.length; i++) expect(idx[i]).toBeGreaterThan(idx[i - 1]);
  });

  it('is done and sunny when nothing remains', () => {
    const f = forecastRelease(data({ issues: [issue('A-1', { statusCategory: 'done' })], historyResolved: steadyHistory(1) }));
    expect(f.remaining).toBe(0);
    expect(f.chanceByDue).toBe(1);
    expect(f.weather).toBe('sunny');
  });

  it('has no chance or weather when the release has no due date', () => {
    const f = forecastRelease(data({ issues: open(5), historyResolved: steadyHistory(2), release: release({ releaseDate: null }) }));
    expect(f.chanceByDue).toBeNull();
    expect(f.weather).toBeNull();
    expect(f.p85).not.toBeNull();
  });

  it('gives zero chance when the due date has passed and work remains', () => {
    const f = forecastRelease(data({ issues: open(5), historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-10' }) }));
    expect(f.chanceByDue).toBe(0);
  });

  describe('thin history fallback', () => {
    it('estimates with low confidence from the few tickets there are', () => {
      const f = forecastRelease(data({ issues: open(10), historyResolved: steadyHistory(1).slice(0, 10) }), { seed: 1 });
      expect(f.method).toBe('estimate');
      expect(f.lowConfidence).toBe(true);
      expect(f.assumedPace).toBe(false);
      expect(f.chanceByDue).not.toBeNull();
    });

    it('uses the release’s own pace when there is no project history', () => {
      const issues = [
        ...open(6),
        ...Array.from({ length: 9 }, (_, i) => issue(`D-${i}`, { statusCategory: 'done', resolved: '2026-12-08T10:00:00Z' })),
      ];
      const f = forecastRelease(data({ issues, release: release({ startDate: '2026-12-01', releaseDate: '2026-12-18' }) }), { seed: 1 });
      expect(f.method).toBe('estimate');
      expect(f.assumedPace).toBe(false);
      // 9 done in 9 working days -> ~1/day; 6 left with 5 days to go: a real but uncertain chance.
      expect(f.chanceByDue!).toBeGreaterThan(0.1);
      expect(f.chanceByDue!).toBeLessThan(0.9);
    });

    it('falls back to an assumed pace on an empty site, and says so', () => {
      const f = forecastRelease(data({ issues: open(4) }), { seed: 1 });
      expect(f.assumedPace).toBe(true);
      expect(f.lowConfidence).toBe(true);
      expect(f.p50).not.toBeNull();
    });
  });
});

describe('forecastRelease, finish beyond the simulated year', () => {
  it('runs the curve out to the end of the simulated year when the 95% date is beyond it', () => {
    const input = data({ issues: open(300), historyResolved: steadyHistory(1), release: release({ releaseDate: null }) });
    const f = forecastRelease(input, { seed: 5 });
    expect(f.p95).toBeNull();
    expect(f.curve[f.curve.length - 1].index).toBe(260);
    expect(f.curve.length).toBeLessThanOrEqual(60);
  });
});

describe('forecastRelease for a young project', () => {
  it("measures pace only from the project's first finished ticket", () => {
    // Four tickets a day for the last 10 working days; nothing before (the project is new).
    const recent = steadyHistory(4).filter((iso) => iso >= '2026-11-30');
    const d = data({ issues: open(8), historyResolved: recent, firstResolved: [...recent].sort()[0] });
    const f = forecastRelease(d);
    expect(f.method).toBe('history');
    expect(f.throughputPerWeek).toBeCloseTo(20, 5);
    expect(f.historyDaysUsed).toBe(14);
  });
  it('uses the full window when the project is older than it', () => {
    const f = forecastRelease(data({ issues: open(8), historyResolved: steadyHistory(2), firstResolved: '2025-01-01T00:00:00.000Z' }));
    expect(f.throughputPerWeek).toBeCloseTo(10, 5);
    expect(f.historyDaysUsed).toBe(84);
  });
});

describe('forecastRelease with days off', () => {
  // 2/day, 10 open, from Mon 12-14: done Fri 12-18 without days off.
  const base = { issues: open(10), historyResolved: steadyHistory(2) };

  it('moves the finish past the days off and says which days it skipped', () => {
    const f = forecastRelease(data({ ...base, daysOff: ['2026-12-16', '2026-12-17'], release: release({ releaseDate: '2026-12-22' }) }));
    expect(f.p50).toBe('2026-12-22');
    expect(f.daysOff).toEqual(['2026-12-16', '2026-12-17']);
  });

  it('counts a due date on a day off as the working day before it', () => {
    const due = release({ releaseDate: '2026-12-18' });
    expect(forecastRelease(data({ ...base, release: due })).chanceByDue).toBe(1);
    expect(forecastRelease(data({ ...base, release: due, daysOff: ['2026-12-18'] })).chanceByDue).toBe(0);
  });
});
