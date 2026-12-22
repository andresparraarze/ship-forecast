// Turns a forecast into plain sentences. Shared by the UI and the Rovo / MCP
// actions so every surface says the same thing in the same words.
import type { TimelineEvent } from './timelapse';
import type { Forecast } from './forecast';
import type { Front } from './fronts';
import type { Replay } from './replay';
import type { RiskSignal } from './risks';
import type { DayString, IssueSnapshot } from './types';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-24" -> "Thu, Dec 24"; with a reference day in another year, "Thu, Nov 18, 2027". */
export function formatDay(day: DayString, ref?: DayString): string {
  const d = new Date(`${day}T00:00:00Z`);
  const text = `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return ref && ref.slice(0, 4) !== day.slice(0, 4) ? `${text}, ${day.slice(0, 4)}` : text;
}

/** A ticket's reasons as one sentence: "Reopened once; nobody is assigned". */
export function describeSignals(signals: RiskSignal[]): string {
  return signals.map((s, i) => (i === 0 ? s.text : s.text.charAt(0).toLowerCase() + s.text.slice(1))).join('; ');
}

/** Whole percent, but 0% and 100% only when the simulation really says so. */
export function formatPercent(chance: number): string {
  if (chance <= 0) return '0%';
  if (chance >= 1) return '100%';
  return `${Math.min(99, Math.max(1, Math.round(chance * 100)))}%`;
}


/**
 * "88% sure by Fri, Dec 25": the real chance by the 85% day, so it matches the day-by-day table.
 * (With few tickets the chance moves in steps, so the 85% day is often well past 85%.)
 */
export function sureBy(f: Pick<Forecast, 'p85' | 'p85Chance' | 'start'>): string {
  if (!f.p85 || f.p85Chance === null) return 'Not likely done within a year';
  return `${formatPercent(f.p85Chance)} sure by ${formatDay(f.p85, f.start)}`;
}

/** "Most likely done Mon, Dec 21. 88% sure by Fri, Dec 25." Names the day once when both are the same. */
export function describeLikely(f: Pick<Forecast, 'p50' | 'p85' | 'p85Chance' | 'start'>): string {
  if (!f.p50) return 'Not likely done within a year.';
  const likely = `Most likely done ${formatDay(f.p50, f.start)}`;
  if (f.p85 === f.p50 && f.p85Chance !== null) return `${likely}, ${formatPercent(f.p85Chance)} sure by then.`;
  return `${likely}. ${sureBy(f)}.`;
}

export interface ForecastText {
  headline: string;
  likely: string;
  reasons: string[];
  confidence: string | null;
}

export function describeForecast(f: Forecast, releaseName: string): ForecastText {
  const when = (day: DayString | null) => (day ? formatDay(day, f.start) : 'not within a year');
  const likely = describeLikely(f);
  let headline: string;
  if (f.remaining === 0) headline = `Every ticket in ${releaseName} is done.`;
  else if (f.chanceByDue === null || !f.dueDate) headline = `${releaseName} has no due date. Most likely done ${when(f.p50)}.`;
  else headline = `There's a ${formatPercent(f.chanceByDue)} chance ${releaseName} ships by ${formatDay(f.dueDate, f.start)}.`;

  const reasons = f.risks.slice(0, 3).map((r) => `${r.key} ${r.summary}: ${describeSignals(r.signals)}`);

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

/** "Two weeks before v1.9 was due, Shipcast would have said … It finished …" */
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
  return `Two weeks before ${r.release} was due, Shipcast would have said ${said}. It finished ${formatDay(r.actualFinish, r.callDay)}${off}.`;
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

/** "PAY-159 is waiting on Platform's PLAT-42, … Platform has a 35% chance of finishing it by Wed, Dec 23 (most likely Mon, Dec 28)." */
export function describeFront(front: Front, start: DayString): string {
  const waiting = `${list(front.blocks)} ${front.blocks.length === 1 ? 'is' : 'are'} waiting on ${front.projectName}'s ${front.key}, ${front.summary}.`;
  const likely = front.likely ? formatDay(front.likely, start) : null;
  if (front.chanceInTime === null || !front.neededBy) {
    return `${waiting} ${front.projectName} ${likely ? `most likely finishes it ${likely}` : "isn't likely to finish it within a year"}.`;
  }
  const when = !likely ? 'not likely within a year' : front.likely === front.neededBy ? 'most likely that day' : `most likely ${likely}`;
  return `${waiting} ${front.projectName} has a ${formatPercent(front.chanceInTime)} chance of finishing it by ${formatDay(front.neededBy, start)} (${when}).`;
}

/** What waiting on other teams costs the release, when it costs at least 5 points; null otherwise. */
export function describeFrontCost(
  f: Pick<Forecast, 'fronts' | 'chanceByDue' | 'chanceWithoutFronts'>,
  releaseName: string,
): string | null {
  if (f.fronts.length === 0 || f.chanceByDue === null || f.chanceWithoutFronts === null) return null;
  if (f.chanceWithoutFronts - f.chanceByDue < 0.05) return null;
  const teams = [...new Set(f.fronts.map((x) => x.projectName))];
  const who = teams.length === 1 ? teams[0] : 'other teams';
  return `Without waiting on ${who}, ${releaseName} would be at ${formatPercent(f.chanceWithoutFronts)}.`;
}

/**
 * The comment Shipcast posts on another team's ticket: who is waiting on it, the chance they finish it
 * in time, and what the wait costs the release. Plain text; the forecast link is spelled out.
 */
export function describeFrontNotice(
  f: Pick<Forecast, 'start' | 'dueDate' | 'chanceByDue' | 'chanceWithoutFronts' | 'fronts'>,
  front: Front,
  ctx: { projectName: string; releaseName: string; pageUrl: string | null },
): string {
  const day = (d: DayString) => formatDay(d, f.start);
  const who = `${ctx.projectName} ${ctx.releaseName}${f.dueDate ? ` (due ${day(f.dueDate)})` : ''}`;
  const parts = [`${who} is waiting on this ticket: ${front.blocks.join(', ')}.`];
  if (front.neededBy && front.chanceInTime !== null) {
    parts.push(
      `Shipcast gives ${front.projectName} a ${formatPercent(front.chanceInTime)} chance of finishing it by ${day(front.neededBy)}, the last day that still works for the release.`,
    );
    if (f.chanceByDue !== null && f.chanceWithoutFronts !== null && f.chanceWithoutFronts - f.chanceByDue >= 0.05) {
      const teams = new Set(f.fronts.map((x) => x.projectName));
      const wait = f.fronts.length === 1 ? 'this wait' : teams.size === 1 ? `waiting on ${front.projectName}` : 'waiting on other teams';
      parts.push(`Without ${wait}, ${ctx.releaseName} would be at ${formatPercent(f.chanceWithoutFronts)}.`);
    }
  } else {
    parts.push(
      front.likely
        ? `Shipcast expects ${front.projectName} to finish it around ${day(front.likely)}.`
        : `Shipcast doesn't expect ${front.projectName} to finish it within a year.`,
    );
  }
  if (ctx.pageUrl) parts.push(`Forecast: ${ctx.pageUrl}`);
  return parts.join(' ');
}

/** Where the release is likely to land on the calendar: the most likely day and the 90% window. */
export function describeLanding(f: { start: DayString; p5: DayString | null; p50: DayString | null; p95: DayString | null }): string {
  const day = (d: DayString) => formatDay(d, f.start);
  if (!f.p50) return 'Most simulated futures take over a year.';
  if (!f.p95) return `Most likely done ${day(f.p50)}. More than 1 in 20 simulated futures take over a year.`;
  if (f.p5 === f.p95) return `Nearly every simulated future finishes on ${day(f.p50)}.`;
  return `Most likely done ${day(f.p50)}. Nine in ten simulated futures finish between ${day(f.p5 ?? f.start)} and ${day(f.p95)}.`;
}

/** One line on how the chance moved since a week ago; a storm warning names its causes. */
export function describeChange(
  c: { since: DayString; before: number; now: number; warning: boolean; added: string[]; waits?: { key: string; on: string }[]; paceBefore: number; paceNow: number; remaining: number },
  releaseName: string,
): string {
  const since = formatDay(c.since);
  if (!c.warning) {
    if (Math.abs(c.now - c.before) < 0.05) return `About the same as on ${since} (${formatPercent(c.before)}).`;
    return `${c.now > c.before ? 'Up' : 'Down'} from ${formatPercent(c.before)} on ${since}.`;
  }
  const head = `Storm warning: the chance ${releaseName} ships on time fell from ${formatPercent(c.before)} to ${formatPercent(c.now)} since ${since}.`;
  const causes: string[] = [];
  const waits = c.waits ?? [];
  if (waits.length > 0) {
    const more = waits.length - 1;
    causes.push(`${waits[0].key} started waiting on another team's ${waits[0].on}${more > 0 ? ` (and ${more} more like it)` : ''}`);
  }
  if (c.added.length > 0) {
    const n = c.added.length;
    const names = n <= 4 ? list(c.added) : `${c.added.slice(0, 4).join(', ')} and ${n - 4} more`;
    causes.push(`${n} ticket${n === 1 ? ' was' : 's were'} added (${names})`);
  }
  if (c.paceBefore > 0 && c.paceNow < c.paceBefore * 0.85) {
    causes.push(`the pace slipped from ${c.paceBefore.toFixed(1)} to ${c.paceNow.toFixed(1)} tickets a week`);
  }
  if (causes.length > 0) return `${head} Since then, ${causes.length > 2 ? `${causes.slice(0, -1).join(', ')} and ${causes[causes.length - 1]}` : causes.join(' and ')}.`;
  return `${head} Nothing was added and the pace held, but ${c.remaining} ticket${c.remaining === 1 ? ' is' : 's are'} still open as the due date gets closer.`;
}

const joinKeys = (keys: string[]) => (keys.length <= 1 ? keys.join('') : `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`);

/** One replayed day's event, for the "How we got here" strip. */
export function describeEvent(e: TimelineEvent): string {
  switch (e.kind) {
    case 'finished':
      return e.keys.length === 1 ? `${e.keys[0]} finished` : `${e.keys.length} tickets finished`;
    case 'added':
      return `${joinKeys(e.keys)} added to the release`;
    case 'reopened':
      return `${joinKeys(e.keys)} reopened`;
    case 'waiting':
      return `Now waiting on ${joinKeys(e.keys)}`;
  }
}
