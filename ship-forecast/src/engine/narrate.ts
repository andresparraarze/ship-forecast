// Turns a forecast into plain sentences. Shared by the UI and the Rovo / MCP
// actions so every surface says the same thing in the same words.
import type { Forecast } from './forecast';
import type { DayString } from './types';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-24" -> "Thu, Dec 24"; with a reference day in another year, "Thu, Nov 18, 2027". */
export function formatDay(day: DayString, ref?: DayString): string {
  const d = new Date(`${day}T00:00:00Z`);
  const text = `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return ref && ref.slice(0, 4) !== day.slice(0, 4) ? `${text}, ${day.slice(0, 4)}` : text;
}

/** Whole percent, but 0% and 100% only when the simulation really says so. */
export function formatPercent(chance: number): string {
  if (chance <= 0) return '0%';
  if (chance >= 1) return '100%';
  return `${Math.min(99, Math.max(1, Math.round(chance * 100)))}%`;
}


export interface ForecastText {
  headline: string;
  likely: string;
  reasons: string[];
  confidence: string | null;
}

export function describeForecast(f: Forecast, releaseName: string): ForecastText {
  const when = (day: DayString | null) => (day ? formatDay(day, f.start) : 'not within a year');
  const likely = `Most likely done ${when(f.p50)}. 85% sure by ${when(f.p85)}.`;
  let headline: string;
  if (f.remaining === 0) headline = `Every ticket in ${releaseName} is done.`;
  else if (f.chanceByDue === null || !f.dueDate) headline = `${releaseName} has no due date. Most likely done ${when(f.p50)}.`;
  else headline = `There's a ${formatPercent(f.chanceByDue)} chance ${releaseName} ships by ${formatDay(f.dueDate, f.start)}.`;

  const reasons = f.risks.slice(0, 3).map((r) => `${r.key} ${r.summary}: ${r.signals.map((s) => s.text).join('; ')}`);

  const confidence = !f.lowConfidence
    ? null
    : f.assumedPace
      ? 'Low confidence: no finished work yet, so this assumes about one ticket a day.'
      : 'Low confidence: fewer than 15 tickets finished in the last 12 weeks, so this is an estimate.';

  return { headline, likely, reasons, confidence };
}

/** One sentence on what leaving `count` tickets out did to the forecast. */
export function describeWhatIf(before: Forecast, after: Forecast, count: number): string {
  const tickets = `${count} ticket${count === 1 ? '' : 's'}`;
  const finish = (f: Forecast) => (f.p50 ? formatDay(f.p50, f.start) : 'over a year away');
  const finishMove =
    before.p50 === after.p50
      ? `the likely finish at ${finish(after)}`
      : `moves the likely finish from ${finish(before)} to ${finish(after)}`;

  if (before.chanceByDue === null || after.chanceByDue === null) {
    return `Leaving out ${tickets} ${before.p50 === after.p50 ? `keeps ${finishMove}` : finishMove}.`;
  }
  const from = formatPercent(before.chanceByDue);
  const to = formatPercent(after.chanceByDue);
  if (from !== to) return `Leaving out ${tickets} moves the chance from ${from} to ${to}.`;
  return before.p50 === after.p50
    ? `Leaving out ${tickets} keeps the chance at ${to} and ${finishMove}.`
    : `Leaving out ${tickets} keeps the chance at ${to}, and ${finishMove}.`;
}
