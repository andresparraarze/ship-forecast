// Turns a forecast into plain sentences. Shared by the UI and the Rovo / MCP
// actions so every surface says the same thing in the same words.
import type { Forecast } from './forecast';
import type { Replay } from './replay';
import type { DayString, IssueSnapshot } from './types';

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

const workingDays = (n: number) => `${n} working day${n === 1 ? '' : 's'}`;

/** "Two weeks before v1.9 was due, Ship Forecast would have said … It finished …" */
export function describeReplay(r: Replay): string {
  const said = r.p50
    ? `most likely ${formatDay(r.p50, r.callDay)}${r.p85 ? ` (85% sure by ${formatDay(r.p85, r.callDay)})` : ''}`
    : 'not within a year';
  const off =
    r.errorDays === null
      ? ''
      : r.errorDays === 0
        ? ', the day it said'
        : r.errorDays > 0
          ? `, ${workingDays(r.errorDays)} later`
          : `, ${workingDays(-r.errorDays)} earlier`;
  return `Two weeks before ${r.release} was due, Ship Forecast would have said ${said}. It finished ${formatDay(r.actualFinish, r.callDay)}${off}.`;
}

export function describeTrackRecord(replays: Replay[]): string {
  const scored = replays.filter((r) => r.errorDays !== null);
  if (scored.length === 0) return 'No finished releases with a due date to replay yet.';
  const worst = Math.max(...scored.map((r) => Math.abs(r.errorDays!)));
  const which = scored.length === 1 ? 'the last release' : `the last ${scored.length} releases`;
  return worst === 0
    ? `Replayed from two weeks out, ${which} finished on the day the forecast said.`
    : `Replayed from two weeks out, ${which} finished within ${workingDays(worst)} of the forecast.`;
}

/**
 * For the ticket panel: where one ticket stands in its release's forecast.
 * `after` is the forecast without this ticket (null when it is done).
 * `waiting` are open tickets in the release that this ticket blocks.
 */
export function describeImpact(
  key: string,
  issues: IssueSnapshot[],
  before: Forecast,
  after: Forecast | null,
  releaseName: string,
  waiting: string[],
): string {
  const day = (d: DayString | null) => (d ? formatDay(d, before.start) : 'not within a year');
  const outlook = (f: Forecast) =>
    f.chanceByDue !== null && f.dueDate
      ? `a ${formatPercent(f.chanceByDue)} chance of shipping by ${day(f.dueDate)}`
      : `most likely done ${day(f.p50)}`;
  const waitingText = waiting.length ? ` ${list(waiting)} ${waiting.length === 1 ? 'is' : 'are'} waiting on it.` : '';
  const issue = issues.find((i) => i.key === key);

  if (!issue) return `${key} isn't in ${releaseName}.${waitingText} ${releaseName} has ${outlook(before)}.`;
  if (issue.statusCategory === 'done' || !after) {
    const has = before.chanceByDue !== null ? `has ${outlook(before)}` : `is ${outlook(before)}`;
    return `${key} is done.${waitingText} ${releaseName} ${has}.`;
  }

  const intro = `${key} is one of ${before.remaining} open tickets in ${releaseName}`;
  if (before.chanceByDue !== null && after.chanceByDue !== null) {
    const was = formatPercent(before.chanceByDue);
    const would = formatPercent(after.chanceByDue);
    const without = was === would ? `Without it, the chance would still be ${would}.` : `Without it, the chance would be ${would}.`;
    return `${intro}, which has ${outlook(before)}. ${without}${waitingText}`;
  }
  return `${intro}, ${outlook(before)}. Without it, ${outlook(after)}.${waitingText}`;
}

function list(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Where the release is likely to land on the calendar: the most likely day and the 90% window. */
export function describeLanding(f: { start: DayString; p5: DayString | null; p50: DayString | null; p95: DayString | null }): string {
  const day = (d: DayString) => formatDay(d, f.start);
  if (!f.p50) return 'Most simulated futures take over a year.';
  if (!f.p95) return `Most likely done ${day(f.p50)}. More than 1 in 20 simulated futures take over a year.`;
  if (f.p5 === f.p95) return `Nearly every simulated future finishes on ${day(f.p50)}.`;
  return `Most likely done ${day(f.p50)}. Nine in ten simulated futures finish between ${day(f.p5 ?? f.start)} and ${day(f.p95)}.`;
}
