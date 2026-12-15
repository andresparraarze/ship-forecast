// Per-ticket risk signals, each with a plain-language reason.
import { toDay } from './dates';
import type { DayString, IssueSnapshot, ReleaseInfo } from './types';

export type RiskCode = 'blocked' | 'stale' | 'reopened' | 'unassigned' | 'added-late';

export interface RiskSignal {
  code: RiskCode;
  text: string;
  weight: number;
}

export interface IssueRisk {
  key: string;
  summary: string;
  score: number;
  signals: RiskSignal[];
}

/** Days with no update before a ticket counts as stale. */
export const STALE_DAYS = 5;

const daysBetween = (from: DayString, to: DayString) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

function signalsFor(issue: IssueSnapshot, release: ReleaseInfo, today: DayString): RiskSignal[] {
  const out: RiskSignal[] = [];

  const openBlockers = issue.blockedBy.filter((b) => !b.done).map((b) => b.key);
  if (openBlockers.length > 0) {
    const list = openBlockers.join(', ');
    out.push({ code: 'blocked', weight: 3, text: `Blocked by ${list}, which ${openBlockers.length === 1 ? "isn't" : "aren't"} done` });
  }

  const idle = daysBetween(toDay(issue.updated), today);
  if (idle >= STALE_DAYS) {
    out.push({ code: 'stale', weight: idle >= 10 ? 3 : 2, text: `No update for ${idle} days` });
  }

  if (issue.reopenCount > 0) {
    out.push({ code: 'reopened', weight: 2, text: `Reopened ${times(issue.reopenCount)}` });
  }

  if (!issue.assigneeName) {
    out.push({ code: 'unassigned', weight: 1, text: 'Nobody is assigned' });
  }

  if (release.startDate && issue.addedToReleaseAt) {
    const late = daysBetween(release.startDate, toDay(issue.addedToReleaseAt));
    if (late > 0) {
      out.push({ code: 'added-late', weight: 1, text: `Added ${late} day${late === 1 ? '' : 's'} after the release started` });
    }
  }

  return out;
}

/** Unfinished tickets with at least one signal, riskiest first. */
export function assessRisks(issues: IssueSnapshot[], release: ReleaseInfo, nowIso: string): IssueRisk[] {
  const today = toDay(nowIso);
  return issues
    .filter((i) => i.statusCategory !== 'done')
    .map((i) => {
      const signals = signalsFor(i, release, today).sort((a, b) => b.weight - a.weight);
      return { key: i.key, summary: i.summary, signals, score: signals.reduce((s, x) => s + x.weight, 0) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key, undefined, { numeric: true }));
}
