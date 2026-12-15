import { describe, expect, it } from 'vitest';
import { dailyThroughput } from '../../src/engine/throughput';
import { historySampler, simulateFinish } from '../../src/engine/montecarlo';
import { mulberry32 } from '../../src/engine/rng';

describe('dailyThroughput', () => {
  // now = Mon 2026-12-14. A 7-day window covers Mon 12-07 .. Sun 12-13: 5 working days.
  const now = '2026-12-14T12:00:00Z';

  it('counts resolutions per working day in the window before today', () => {
    const resolved = [
      '2026-12-07T10:00:00Z', // Mon
      '2026-12-07T15:00:00Z', // Mon
      '2026-12-09T10:00:00Z', // Wed
      '2026-12-11T10:00:00Z', // Fri
    ];
    expect(dailyThroughput(resolved, now, 7)).toEqual([2, 0, 1, 0, 1]);
  });

  it('ignores resolutions outside the window and credits weekend work to the next working day', () => {
    const resolved = [
      '2026-12-01T10:00:00Z', // before window
      '2026-12-14T09:00:00Z', // today: not a complete day yet
      '2026-12-12T10:00:00Z', // Saturday -> not dropped, but there is no next working day in window
      '2026-12-06T10:00:00Z', // Sunday before window start -> counts on Mon 12-07
    ];
    expect(dailyThroughput(resolved, now, 7)).toEqual([1, 0, 0, 0, 0]);
  });
});

describe('simulateFinish', () => {
  it('finishes deterministically with constant throughput', () => {
    // 2 tickets/day, 10 remaining -> done at the end of working day index 4 (5th day).
    const finishes = simulateFinish({ remaining: 10, runs: 100, rng: mulberry32(1), makeSampler: historySampler([2, 2, 2]) });
    expect(new Set(finishes)).toEqual(new Set([4]));
  });

  it('nothing remaining finishes on day 0', () => {
    const finishes = simulateFinish({ remaining: 0, runs: 10, rng: mulberry32(1), makeSampler: historySampler([1]) });
    expect(new Set(finishes)).toEqual(new Set([0]));
  });

  it('marks runs that never finish within maxDays as Infinity', () => {
    const finishes = simulateFinish({ remaining: 5, runs: 10, rng: mulberry32(1), makeSampler: historySampler([0]), maxDays: 30 });
    expect(finishes.every((f) => f === Infinity)).toBe(true);
  });

  it('spreads finish days when throughput varies', () => {
    const finishes = simulateFinish({ remaining: 20, runs: 2000, rng: mulberry32(3), makeSampler: historySampler([0, 1, 2, 5]) });
    const min = Math.min(...finishes);
    const max = Math.max(...finishes);
    expect(min).toBeLessThan(max);
    // Mean throughput is 2/day, so the median should be close to day 9.
    const sorted = [...finishes].sort((a, b) => a - b);
    expect(sorted[1000]).toBeGreaterThanOrEqual(7);
    expect(sorted[1000]).toBeLessThanOrEqual(11);
  });
});
