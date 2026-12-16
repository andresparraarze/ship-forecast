import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/engine/rng';
import { addWorkingDays, isWorkingDay, startDay, subtractWorkingDays, toDay, workingDaysBetween } from '../../src/engine/dates';

describe('mulberry32', () => {
  it('produces the same sequence for the same seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('stays in [0, 1)', () => {
    const r = mulberry32(7);
    for (let i = 0; i < 10_000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('dates', () => {
  it('toDay keeps the UTC calendar day of a timestamp', () => {
    expect(toDay('2026-12-14T23:30:00.000Z')).toBe('2026-12-14');
    expect(toDay('2026-12-15T09:00:00.000+1000')).toBe('2026-12-14');
  });

  it('weekends are not working days', () => {
    expect(isWorkingDay('2026-12-18')).toBe(true); // Friday
    expect(isWorkingDay('2026-12-19')).toBe(false); // Saturday
    expect(isWorkingDay('2026-12-20')).toBe(false); // Sunday
  });

  it('addWorkingDays skips weekends', () => {
    expect(addWorkingDays('2026-12-18', 1)).toBe('2026-12-21'); // Fri -> Mon
    expect(addWorkingDays('2026-12-14', 4)).toBe('2026-12-18'); // Mon -> Fri
    expect(addWorkingDays('2026-12-14', 0)).toBe('2026-12-14');
  });

  it('startDay is today on a working day, else the next working day', () => {
    expect(startDay('2026-12-14T15:00:00Z')).toBe('2026-12-14');
    expect(startDay('2026-12-19T15:00:00Z')).toBe('2026-12-21');
  });

  it('workingDaysBetween counts working days in [from, to)', () => {
    expect(workingDaysBetween('2026-12-14', '2026-12-21')).toBe(5);
    expect(workingDaysBetween('2026-12-14', '2026-12-14')).toBe(0);
    expect(workingDaysBetween('2026-12-19', '2026-12-21')).toBe(0);
  });
});

describe('days off', () => {
  const off = new Set(['2026-12-24', '2026-12-25']);
  it('are not working days', () => {
    expect(isWorkingDay('2026-12-24', off)).toBe(false);
    expect(isWorkingDay('2026-12-23', off)).toBe(true);
  });
  it('are skipped when counting and moving by working days', () => {
    expect(addWorkingDays('2026-12-23', 1, off)).toBe('2026-12-28');
    expect(subtractWorkingDays('2026-12-28', 1, off)).toBe('2026-12-23');
    expect(workingDaysBetween('2026-12-21', '2026-12-28', off)).toBe(3);
    expect(startDay('2026-12-24T15:00:00Z', off)).toBe('2026-12-28');
  });
});
