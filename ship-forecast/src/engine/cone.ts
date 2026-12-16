// The "hurricane cone": where the release is likely to land, laid out on a calendar.
// Each cell carries the chance the work finishes in it; the cone is the span where
// 90% of simulated futures finish (5% to 95%), and the most likely day is the eye.
import { addDays, addWorkingDays, isWorkingDay, type DaysOff } from './dates';
import type { Forecast } from './forecast';
import type { DayString } from './types';

/** More weeks than this and the calendar switches to one cell per week, one row per month. */
export const MAX_DAY_ROWS = 12;
/** In the month calendar, months where fewer futures than this finish are folded into one gap row. */
const GAP_CHANCE = 0.001;

export interface ConeCell {
  /** First day of the cell (a week cell starts on its Monday). */
  from: DayString;
  /** Last day of the cell (a week cell ends on its Friday). */
  to: DayString;
  /** Chance (0–1) that the last ticket is finished within this cell. */
  chance: number;
  /** Chance (0–1) of being done by the end of this cell. */
  by: number;
  inCone: boolean;
  /** Holds the most likely (50%) finish day. */
  likely: boolean;
  /** Holds the release's due date. */
  due: boolean;
  /** Holds the forecast's first day. */
  start: boolean;
  /** A team day off (day calendar only). */
  off: boolean;
}

export interface ConeRow {
  /** Monday of the week (day calendar) or of the month's first week (week calendar). */
  from: DayString;
  /** Five cells; null for days before the forecast starts, or a month's missing fifth week. */
  cells: (ConeCell | null)[];
  /** Chance (0–1) of being done by the end of the row. */
  by: number;
  /** A folded run of months where (almost) no simulated future finishes: the Monday of the last week it covers. No cells. */
  gap?: DayString;
}

export interface Cone {
  unit: 'day' | 'week';
  rows: ConeRow[];
  /** The largest cell chance, for scaling the shading. */
  peak: number;
}

type ConeInput = Pick<Forecast, 'start' | 'remaining' | 'chances' | 'p5' | 'p50' | 'p95' | 'dueDate'> & Partial<Pick<Forecast, 'daysOff'>>;

const dayOfWeek = (day: DayString) => new Date(`${day}T00:00:00Z`).getUTCDay();
const mondayOf = (day: DayString) => addDays(day, -((dayOfWeek(day) + 6) % 7));
/** The working day on or before `day`. */
const workingOnOrBefore = (day: DayString, off: DaysOff) => {
  let d = day;
  while (!isWorkingDay(d, off)) d = addDays(d, -1);
  return d;
};

export function buildCone(f: ConeInput): Cone | null {
  if (f.remaining === 0 || f.chances.length === 0) return null;
  const off: DaysOff = new Set(f.daysOff ?? []);

  const index = new Map<DayString, number>();
  let lastDay = f.start;
  for (let i = 0; i < f.chances.length; i++) {
    lastDay = addWorkingDays(f.start, i, off);
    index.set(lastDay, i);
  }
  /** Chance of being done by the end of a calendar day. */
  const by = (day: DayString): number => {
    if (day < f.start) return 0;
    if (day >= lastDay) return f.chances[f.chances.length - 1];
    return f.chances[index.get(workingOnOrBefore(day, off))!];
  };
  const within = (day: DayString) => by(day) - by(addDays(day, -1));

  // The due date is drawn on its own day even when that day is off; at the weekend, on the Friday.
  const due = f.dueDate && f.dueDate >= f.start ? workingOnOrBefore(f.dueDate, new Set()) : null;
  const end = [f.p95 ?? lastDay, due ?? f.start].sort()[1];
  const coneFrom = f.p5;
  const coneTo = f.p95 ?? '9999-12-31';

  const mondays: DayString[] = [];
  for (let m = mondayOf(f.start); m <= mondayOf(end); m = addDays(m, 7)) mondays.push(m);

  const cells: ConeCell[] = [];
  let rows: ConeRow[];
  if (mondays.length <= MAX_DAY_ROWS) {
    rows = mondays.map((monday) => {
      const row: (ConeCell | null)[] = [];
      for (let k = 0; k < 5; k++) {
        const d = addDays(monday, k);
        if (d < f.start) {
          row.push(null);
          continue;
        }
        const cell: ConeCell = {
          from: d,
          to: d,
          chance: within(d),
          by: by(d),
          inCone: coneFrom !== null && d >= coneFrom && d <= coneTo,
          likely: d === f.p50,
          due: d === due,
          start: d === f.start,
          off: off.has(d),
        };
        row.push(cell);
        cells.push(cell);
      }
      return { from: monday, cells: row, by: by(addDays(monday, 4)) };
    });
  } else {
    rows = [];
    for (const monday of mondays) {
      const friday = addDays(monday, 4);
      const contains = (d: DayString | null) => d !== null && d >= monday && d <= friday;
      const cell: ConeCell = {
        from: monday,
        to: friday,
        chance: by(friday) - by(addDays(monday, -1)),
        by: by(friday),
        inCone: coneFrom !== null && friday >= coneFrom && monday <= coneTo,
        likely: contains(f.p50),
        due: contains(due),
        start: contains(f.start),
        off: false,
      };
      cells.push(cell);
      const row = rows[rows.length - 1];
      if (row && row.from.slice(0, 7) === monday.slice(0, 7)) {
        row.cells[row.cells.findIndex((c) => c === null)] = cell;
        row.by = cell.by;
      } else {
        rows.push({ from: monday, cells: [cell, null, null, null, null], by: cell.by });
      }
    }
    rows = foldQuietMonths(rows);
  }

  return { unit: mondays.length <= MAX_DAY_ROWS ? 'day' : 'week', rows, peak: Math.max(0, ...cells.map((c) => c.chance)) };
}

/** Merges consecutive months with (almost) no chance of finishing, unless they hold the due date. */
function foldQuietMonths(rows: ConeRow[]): ConeRow[] {
  const out: ConeRow[] = [];
  for (const row of rows) {
    const cells = row.cells.filter((c): c is ConeCell => c !== null);
    const quiet = cells.reduce((sum, c) => sum + c.chance, 0) < GAP_CHANCE && !cells.some((c) => c.due);
    if (!quiet) {
      out.push(row);
      continue;
    }
    const last = cells[cells.length - 1].from;
    const prev = out[out.length - 1];
    if (prev?.gap) {
      prev.gap = last;
      prev.by = row.by;
    } else {
      out.push({ from: row.from, cells: [], by: row.by, gap: last });
    }
  }
  return out;
}
