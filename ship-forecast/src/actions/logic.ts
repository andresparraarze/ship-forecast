// Pure logic behind the Rovo / MCP actions: choosing the release, reading
// ticket keys, and phrasing answers. No Forge imports, so it is unit-tested.
import type { Forecast } from '../engine/forecast';
import { describeForecast, formatDay, formatPercent } from '../engine/narrate';
import type { ReleaseInfo } from '../engine/types';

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

export function forecastAnswer(f: Forecast, release: ReleaseInfo) {
  const text = describeForecast(f, release.name);
  const parts = [text.headline, text.likely];
  if (text.reasons.length > 0) parts.push(`Biggest risks: ${text.reasons.join(' | ')}.`);
  if (text.confidence) parts.push(text.confidence);
  return {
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
  };
}

export function risksAnswer(f: Forecast, release: ReleaseInfo) {
  const risks = f.risks.slice(0, 5);
  return {
    answer:
      risks.length === 0
        ? `No risky tickets in ${release.name} right now.`
        : `Riskiest tickets in ${release.name}: ${risks.map((r) => `${r.key} ${r.summary}: ${r.signals.map((s) => s.text).join('; ')}`).join(' | ')}.`,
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
