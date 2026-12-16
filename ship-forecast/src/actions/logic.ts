// Pure logic behind the Rovo / MCP actions: choosing the release, reading
// ticket keys, and phrasing answers. No Forge imports, so it is unit-tested.
import type { CutPlan } from '../engine/cut';
import type { Forecast } from '../engine/forecast';
import { describeChange, describeForecast, describeFront, describeFrontCost, describeFrontNotice, describeSignals, formatDay, formatPercent } from '../engine/narrate';
import type { Change } from '../engine/warning';
import { forecastRelease } from '../engine/forecast';
import type { ForecastData, IssueSnapshot, ReleaseInfo } from '../engine/types';

export type Picked = ReleaseInfo | { error: string };

const names = (rs: ReleaseInfo[]) => rs.map((r) => r.name).join(', ');

/**
 * Finds the release a person means: by id, exact name, or a unique partial name.
 * With no query, the soonest release that has a due date (releases arrive sorted by due date).
 */
export function pickRelease(releases: ReleaseInfo[], query: string | undefined): Picked {
  if (releases.length === 0) return { error: 'There are no open releases.' };
  const q = query?.trim().toLowerCase();
  if (!q) return releases.find((r) => r.releaseDate) ?? releases[0];

  const exact = releases.find((r) => r.id === q || r.name.toLowerCase() === q);
  if (exact) return exact;
  const partial = releases.filter((r) => r.name.toLowerCase().includes(q));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) return { error: `More than one release matches "${query!.trim()}": ${names(partial)}. Which one?` };
  return { error: `No open release matches "${query!.trim()}". Open releases: ${names(releases)}.` };
}

/** "pay-154, PAY-155 pay-160" -> ["PAY-154", "PAY-155", "PAY-160"]; anything else is dropped. */
export function parseTicketKeys(input: string | undefined): string[] {
  const keys = (input ?? '').toUpperCase().match(/\b[A-Z][A-Z0-9_]*-\d+\b/g) ?? [];
  return [...new Set(keys)];
}

const pct = (x: number | null) => (x === null ? null : Math.round(x * 100));

function joinKeys(keys: string[]): string {
  if (keys.length <= 1) return keys.join('');
  return `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
}

/** "Storm front: …" sentences for work waiting on other teams, then what the wait costs. */
function frontsText(f: Forecast, release: ReleaseInfo): string[] {
  const parts = f.fronts.map((x) => `Storm front: ${describeFront(x, f.start)}`);
  const cost = describeFrontCost(f, release.name);
  return cost ? [...parts, cost] : parts;
}

export function forecastAnswer(f: Forecast, release: ReleaseInfo, change: Change | null = null) {
  const text = describeForecast(f, release.name);
  const moved = change ? describeChange(change, release.name) : null;
  // A storm warning is news: it goes right after the headline. A quiet change goes last.
  const parts = change?.warning ? [text.headline, moved!, text.likely] : [text.headline, text.likely];
  parts.push(...frontsText(f, release));
  if (text.reasons.length > 0) parts.push(`Biggest risks: ${text.reasons.join(' | ')}.`);
  if (text.confidence) parts.push(text.confidence);
  if (moved && !change?.warning) parts.push(moved);
  return {
    stormWarning: change?.warning ?? false,
    chanceAWeekAgo: change ? pct(change.before) : null,
    answer: parts.join(' '),
    release: release.name,
    dueDate: f.dueDate,
    chanceByDueDate: pct(f.chanceByDue),
    weather: f.weather,
    likelyDone: f.p50,
    done85PercentSure: f.p85,
    done95PercentSure: f.p95,
    ticketsLeft: f.remaining,
    ticketsDone: f.done,
    finishedPerWeek: Number(f.throughputPerWeek.toFixed(1)),
    lowConfidence: f.lowConfidence,
    chanceWithoutWaitingOnOtherTeams: pct(f.chanceWithoutFronts),
    waitingOnOtherTeams: f.fronts.map((x) => ({
      ticket: x.key,
      summary: x.summary,
      team: x.projectName,
      blocks: x.blocks,
      chanceInTime: pct(x.chanceInTime),
      neededBy: x.neededBy,
      likelyDone: x.likely,
    })),
  };
}

export function risksAnswer(f: Forecast, release: ReleaseInfo) {
  const risks = f.risks.slice(0, 5);
  const list =
    risks.length === 0
      ? `No risky tickets in ${release.name} right now.`
      : `Riskiest tickets in ${release.name}: ${risks.map((r) => `${r.key} ${r.summary}: ${describeSignals(r.signals)}`).join(' | ')}.`;
  return {
    answer: [...frontsText(f, release), list].join(' '),
    release: release.name,
    risks: risks.map((r) => ({ key: r.key, summary: r.summary, reasons: r.signals.map((s) => s.text) })),
  };
}

export function scopeCutAnswer(before: Forecast, after: Forecast, release: ReleaseInfo, cut: string[], unknown: string[]) {
  const due = before.dueDate ? ` by ${formatDay(before.dueDate, before.start)}` : '';
  const parts: string[] = [];
  if (cut.length === 0) parts.push(`None of those tickets are open in ${release.name}, so the forecast is unchanged.`);
  else if (before.chanceByDue !== null && after.chanceByDue !== null)
    parts.push(
      `Leaving out ${joinKeys(cut)} moves ${release.name} from ${formatPercent(before.chanceByDue)} to ${formatPercent(after.chanceByDue)}${due}.`,
    );
  else
    parts.push(
      `Leaving out ${joinKeys(cut)} moves the likely finish of ${release.name} from ${before.p50 ? formatDay(before.p50, before.start) : 'over a year'} to ${after.p50 ? formatDay(after.p50, after.start) : 'over a year'}.`,
    );
  for (const k of unknown) parts.push(`${k} is not an open ticket in ${release.name}, so it was ignored.`);
  parts.push('Nothing was changed in Jira.');
  return {
    answer: parts.join(' '),
    release: release.name,
    leftOut: cut,
    ignored: unknown,
    chanceBefore: pct(before.chanceByDue),
    chanceAfter: pct(after.chanceByDue),
    weatherBefore: before.weather,
    weatherAfter: after.weather,
    likelyDoneAfter: after.p50,
  };
}

/**
 * Noon UTC on the person's own calendar day, so the engine (which counts UTC days)
 * starts from the same "today" they see. Unknown time zones fall back to UTC.
 */
export function localNoon(timeZone: string | undefined, at: Date = new Date()): string {
  let day = at.toISOString().slice(0, 10);
  if (timeZone) {
    try {
      // en-CA formats dates as YYYY-MM-DD.
      day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    } catch {
      // RangeError for an unknown zone: keep the UTC day.
    }
  }
  return `${day}T12:00:00.000Z`;
}

// ---------- "Make Friday safe": suggest a cut, then move tickets ----------

/** The release tickets would move to: the next open one by due date, else an undated one. */
export function pickNextRelease(releases: ReleaseInfo[], fromId: string): ReleaseInfo | null {
  const from = releases.find((r) => r.id === fromId);
  const others = releases.filter((r) => r.id !== fromId);
  const later = from?.releaseDate
    ? others.filter((r) => r.releaseDate && r.releaseDate > from.releaseDate!).sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!))
    : [];
  return later[0] ?? others.find((r) => !r.releaseDate) ?? null;
}

/** Which requested keys can be moved: open tickets of this release. The rest, with a reason. */
export function splitMovable(issues: IssueSnapshot[], keys: string[]): { movable: string[]; skipped: string[] } {
  const byKey = new Map(issues.map((i) => [i.key, i]));
  const movable: string[] = [];
  const skipped: string[] = [];
  for (const k of keys) {
    const i = byKey.get(k);
    if (!i) skipped.push(`${k} is not in this release`);
    else if (i.statusCategory === 'done') skipped.push(`${k} is already done`);
    else movable.push(k);
  }
  return { movable, skipped };
}

function list(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function suggestAnswer(plan: CutPlan, release: ReleaseInfo, next: ReleaseInfo | null) {
  const { before, after } = plan;
  const due = before.dueDate ? formatDay(before.dueDate, before.start) : '';
  const now = before.chanceByDue === null ? '' : formatPercent(before.chanceByDue);
  const risks = new Map(before.risks.map((r) => [r.key, describeSignals(r.signals)]));
  const summaries = new Map(before.risks.map((r) => [r.key, r.summary]));
  const describe = (key: string) => {
    const reason = risks.get(key);
    const summary = summaries.get(key);
    return [key, summary, reason ? `(${reason})` : ''].filter(Boolean).join(' ');
  };

  let answer: string;
  if (plan.status === 'no-due-date') answer = `${release.name} has no due date, so there is no date to make safe.`;
  else if (plan.status === 'already-sunny')
    answer = `${release.name} is already sunny: a ${now} chance of shipping by ${due}. No need to cut anything.`;
  else {
    const reach = after?.chanceByDue == null ? '' : `${formatPercent(after.chanceByDue)} (${after.weather})`;
    const cut = list(plan.keys.map(describe));
    const opening = `${release.name} has a ${now} chance of shipping by ${due}.`;
    if (plan.status === 'not-enough')
      answer = `${opening} Even leaving out ${plan.keys.length} tickets (${cut}) only raises it to ${reach}. The due date itself looks out of reach; consider moving it.`;
    else if (!next)
      answer = `${opening} Leaving out ${cut} would raise it to ${reach}. There is no later release to move them to; create one first.`;
    else
      answer = `${opening} Moving ${cut} to ${next.name} raises it to ${reach}. Nothing has changed yet: ask the person before moving them with move_tickets_to_release.`;
  }
  return {
    answer,
    release: release.name,
    status: plan.status,
    suggestedKeys: plan.keys,
    moveTo: next?.name ?? null,
    chanceBefore: pct(before.chanceByDue),
    chanceAfter: after ? pct(after.chanceByDue) : null,
  };
}

export function moveAnswer(moved: string[], skipped: string[], from: ReleaseInfo, to: ReleaseInfo, after: Forecast): string {
  const parts = [moved.length ? `Moved ${list(moved)} from ${from.name} to ${to.name}.` : 'Nothing was moved.'];
  for (const s of skipped) parts.push(`${s}.`);
  if (after.chanceByDue !== null && after.dueDate)
    parts.push(`There's now a ${formatPercent(after.chanceByDue)} chance ${from.name} ships by ${formatDay(after.dueDate, after.start)}.`);
  else parts.push(describeForecast(after, from.name).headline);
  return parts.join(' ');
}

/**
 * The comment for another team's ticket the release is waiting on, or why there is none. Only a
 * current storm front qualifies, so a tampered or stale key never gets a comment.
 */
export function noticeFor(
  data: ForecastData,
  blockerKey: string,
  ctx: { projectName: string; pageUrl: string | null },
): { ticket: string; text: string } | string {
  const key = blockerKey.trim().toUpperCase();
  const f = forecastRelease(data);
  const front = f.fronts.find((x) => x.key === key);
  if (!front) return `${key} isn't a ticket from another team that ${data.release.name} is waiting on, so Shipcast won't comment on it.`;
  return { ticket: front.key, text: describeFrontNotice(f, front, { ...ctx, releaseName: data.release.name }) };
}

/** The Shipcast page for a project, from the module's local id; null when it can't be worked out. */
export function appPageUrl(siteUrl: string | undefined, localId: string | undefined, projectKey: string): string | null {
  const m = /extension\/([0-9a-z-]+)\/([0-9a-z-]+)\//i.exec(localId ?? '');
  if (!siteUrl || !m) return null;
  return `${siteUrl.replace(/\/$/, '')}/jira/software/projects/${encodeURIComponent(projectKey)}/apps/${m[1]}/${m[2]}`;
}
