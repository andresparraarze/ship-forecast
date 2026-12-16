import { describe, expect, it } from 'vitest';
import { buildCone } from '../../src/engine/cone';
import { forecastRelease } from '../../src/engine/forecast';
import { describeLanding } from '../../src/engine/narrate';
import { data, issue, release, steadyHistory } from '../fixtures';

const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`A-${i + 1}`));

/** Days of a row that are real cells, as "day:chance" for compact assertions. */
const cellsOf = (row: { cells: ({ from: string; chance: number } | null)[] }) =>
  row.cells.map((c) => (c ? `${c.from.slice(5)}:${Math.round(c.chance * 100)}` : '-'));

describe('forecast exposes the full chance-by-day and the 5% date', () => {
  it('has the cumulative chance for every working day, unthinned', () => {
    // 2/day, 10 open, from Mon 12-14: certainly done Fri 12-18 (index 4).
    const f = forecastRelease(data({ issues: open(10), historyResolved: steadyHistory(2) }));
    expect(f.chances.slice(0, 6)).toEqual([0, 0, 0, 0, 1, 1]);
    expect(f.p5).toBe('2026-12-18');
  });
});

describe('buildCone', () => {
  it('lays out a week-by-week calendar from the start week through the due week', () => {
    const f = forecastRelease(
      data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-25' }) }),
    );
    const cone = buildCone(f)!;
    expect(cone.unit).toBe('day');
    expect(cone.rows.map((r) => r.from)).toEqual(['2026-12-14', '2026-12-21']);
    expect(cellsOf(cone.rows[0])).toEqual(['12-14:0', '12-15:0', '12-16:0', '12-17:0', '12-18:100']);
    const fri = cone.rows[0].cells[4]!;
    expect([fri.likely, fri.inCone, fri.due]).toEqual([true, true, false]);
    expect(cone.rows[1].cells[4]!.due).toBe(true); // Fri 12-25
    expect(cone.rows.map((r) => r.by)).toEqual([1, 1]);
    expect(cone.rows[0].cells[0]!.start).toBe(true);
  });

  it('leaves the days before the start of the first week empty', () => {
    const f = forecastRelease(
      data({ now: '2026-12-16T12:00:00.000Z', issues: open(4), historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-18' }) }),
    );
    const cone = buildCone(f)!;
    // (The fixture's history ends Mon 12-14, so the finish spreads over Thu and Fri.)
    expect(cellsOf(cone.rows[0]).slice(0, 3)).toEqual(['-', '-', '12-16:0']);
    expect(cone.rows[0].cells[2]!.start).toBe(true);
  });

  it('marks a contiguous cone between the 5% and 95% days, and its days add up to the chance by the last row', () => {
    // Noisy history: 0..4 a day.
    const steady = steadyHistory(4);
    const byDay = new Map<string, string[]>();
    for (const iso of steady) byDay.set(iso.slice(0, 10), [...(byDay.get(iso.slice(0, 10)) ?? []), iso]);
    const noisy = [...byDay.values()].flatMap((list, i) => list.slice(0, i % 5));

    const f = forecastRelease(data({ issues: open(30), historyResolved: noisy }));
    const cone = buildCone(f)!;
    const cells = cone.rows.flatMap((r) => r.cells).filter((c) => c !== null);
    const inCone = cells.map((c) => c.inCone);
    const first = inCone.indexOf(true);
    const last = inCone.lastIndexOf(true);
    expect(first).toBeGreaterThan(-1);
    expect(inCone.slice(first, last + 1).every(Boolean)).toBe(true);
    expect(cells[first].from).toBe(f.p5);
    expect(cells[last].from).toBe(f.p95);
    expect(cells.filter((c) => c.likely).map((c) => c.from)).toEqual([f.p50]);
    expect(cells.reduce((s, c) => s + c.chance, 0)).toBeCloseTo(cone.rows[cone.rows.length - 1].by, 6);
    expect(cone.peak).toBe(Math.max(...cells.map((c) => c.chance)));
  });

  it('switches to weeks grouped by month when the forecast runs for months', () => {
    // 1/day, 150 open: about 30 weeks.
    const f = forecastRelease(data({ issues: open(150), historyResolved: steadyHistory(1), release: release({ releaseDate: null }) }));
    const cone = buildCone(f)!;
    expect(cone.unit).toBe('week');
    expect(cone.rows[0].from).toBe('2026-12-14');
    // Each cell is a Monday-to-Friday week; every week lands in the month of its Monday.
    for (const row of cone.rows) {
      for (const c of row.cells) if (c) expect(c.from.slice(0, 7)).toBe(row.from.slice(0, 7));
    }
    const likely = cone.rows.flatMap((r) => r.cells).filter((c) => c?.likely);
    expect(likely).toHaveLength(1);
    expect(likely[0]!.from <= f.p50! && f.p50! <= likely[0]!.to).toBe(true);
  });

  it('folds months where no simulated future finishes into one gap row, but keeps the due month', () => {
    // 1/day, 150 open: nothing can finish before about July. Due in February.
    const f = forecastRelease(data({ issues: open(150), historyResolved: steadyHistory(1), release: release({ releaseDate: '2027-02-12' }) }));
    const cone = buildCone(f)!;
    const kinds = cone.rows.map((r) => (r.gap ? `gap ${r.from.slice(0, 7)}..${r.gap.slice(0, 7)}` : r.from.slice(0, 7)));
    expect(kinds[0]).toBe('gap 2026-12..2027-01');
    // A gap names the month of its last week's Monday (the week of Mon Jan 25 ends Fri Jan 29).
    expect(kinds[1]).toBe('2027-02'); // the due month stays
    expect(cone.rows[1].cells.some((c) => c?.due)).toBe(true);
    expect(kinds[2]).toMatch(/^gap 2027-03\.\./);
    // After the gaps, every month shown has some chance of finishing in it.
    const shown = cone.rows.slice(3).filter((r) => !r.gap);
    expect(shown.length).toBeGreaterThan(0);
    expect(cone.rows.filter((r) => !r.gap && !r.cells.some((c) => c?.due)).every((r) => r.cells.some((c) => c && c.chance > 0))).toBe(true);
  });

  it('has nothing to draw when the release is already done', () => {
    const f = forecastRelease(data({ issues: [issue('D-1', { statusCategory: 'done' })], historyResolved: steadyHistory(2) }));
    expect(buildCone(f)).toBeNull();
  });
});

describe('describeLanding', () => {
  it('names the likely day and the 90% window', () => {
    expect(describeLanding({ start: '2026-12-14', p5: '2026-12-17', p50: '2026-12-18', p95: '2026-12-22' })).toBe(
      'Most likely done Fri, Dec 18. Nine in ten simulated futures finish between Thu, Dec 17 and Tue, Dec 22.',
    );
  });

  it('says so when nearly every future lands on the same day', () => {
    expect(describeLanding({ start: '2026-12-14', p5: '2026-12-18', p50: '2026-12-18', p95: '2026-12-18' })).toBe(
      'Nearly every simulated future finishes on Fri, Dec 18.',
    );
  });

  it('adds the year for dates in another year, and handles futures past the horizon', () => {
    expect(describeLanding({ start: '2026-12-14', p5: '2027-01-04', p50: '2027-01-08', p95: null })).toBe(
      'Most likely done Fri, Jan 8, 2027. More than 1 in 20 simulated futures take over a year.',
    );
    expect(describeLanding({ start: '2026-12-14', p5: '2027-06-01', p50: null, p95: null })).toBe(
      'Most simulated futures take over a year.',
    );
  });
});

describe('buildCone gap labels', () => {
  it('ends a gap on the Monday of its last week, even when that week runs into the next month', () => {
    // 1/day, 160 open from Mon 2026-12-14: the finish is in late July 2027, so June is quiet,
    // and June's last week (Mon Jun 28) ends Fri Jul 2.
    const f = forecastRelease(data({ issues: open(160), historyResolved: steadyHistory(1), release: release({ releaseDate: null }) }));
    const gaps = buildCone(f)!.rows.filter((r) => r.gap).map((r) => r.gap);
    expect(gaps).toContain('2027-06-28');
  });
});

describe('buildCone with days off', () => {
  it('marks days off and gives them no chance of finishing', () => {
    const f = forecastRelease(
      data({ issues: open(10), historyResolved: steadyHistory(2), daysOff: ['2026-12-16'], release: release({ releaseDate: '2026-12-25' }) }),
    );
    const cone = buildCone(f)!;
    const wed = cone.rows[0].cells[2]!;
    expect(wed.off).toBe(true);
    expect(wed.chance).toBe(0);
    expect(cellsOf(cone.rows[1])[0]).toBe('12-21:100'); // done Mon 12-21, one day later
    expect(cone.rows[0].cells[1]!.off).toBe(false);
  });
});

describe('buildCone with the due date on a day off', () => {
  it('still draws the due date on its own day', () => {
    const f = forecastRelease(
      data({ issues: open(10), historyResolved: steadyHistory(2), daysOff: ['2026-12-24', '2026-12-25'], release: release({ releaseDate: '2026-12-24' }) }),
    );
    const week = buildCone(f)!.rows[1];
    expect(week.cells.filter((c) => c?.due).map((c) => c!.from)).toEqual(['2026-12-24']);
  });
});
