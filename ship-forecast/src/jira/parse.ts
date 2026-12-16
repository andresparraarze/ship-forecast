// Pure helpers that flatten Jira REST JSON into the engine's shapes.
// No Forge imports here, so these are unit-tested directly.
import type { BlockerRef, DayString, IssueSnapshot, StatusCategory } from '../engine/types';

export interface StatusField {
  name: string;
  statusCategory: { key: string };
}

export interface IssueLink {
  type: { inward: string; outward: string };
  inwardIssue?: { key: string; fields: { status: StatusField } };
  outwardIssue?: { key: string; fields: { status: StatusField } };
}

export interface ReleaseIssueFields {
  summary: string;
  status: StatusField;
  assignee: { displayName: string } | null;
  created: string;
  updated: string;
  resolutiondate: string | null;
  issuelinks?: IssueLink[];
}

export interface ChangelogItem {
  field: string;
  from: string | null;
  to: string | null;
}

/**
 * Jira's readable form of `to` (its "toString" field), e.g. "This work item is blocked by PLTF-71".
 * Not declared on ChangelogItem: a property named toString clashes with every object's own.
 */
function readableTo(item: ChangelogItem): string {
  const v = (item as unknown as Record<string, unknown>).toString;
  return typeof v === 'string' ? v : '';
}

export interface Changelog {
  histories: { created: string; items: ChangelogItem[] }[];
}

export function toCategory(key: string): StatusCategory {
  if (key === 'done') return 'done';
  if (key === 'indeterminate') return 'indeterminate';
  return 'new';
}

/** Issues this one "is blocked by" (inward side of a Blocks-type link). */
export function blockersOf(links: IssueLink[] | undefined): BlockerRef[] {
  return (links ?? [])
    .filter((l) => l.inwardIssue && /blocked by/i.test(l.type.inward))
    .map((l) => ({
      key: l.inwardIssue!.key,
      done: l.inwardIssue!.fields.status.statusCategory.key === 'done',
    }));
}

/** When the ticket moved from a done status back to a not-done status, oldest first. */
export function reopenTimes(changelog: Changelog | undefined, categories: Map<string, StatusCategory>): string[] {
  const out: string[] = [];
  for (const h of changelog?.histories ?? []) {
    for (const item of h.items) {
      if (item.field !== 'status' || !item.from || !item.to) continue;
      if (categories.get(item.from) === 'done' && categories.get(item.to) !== 'done') out.push(h.created);
    }
  }
  return out.sort();
}

/** Number of moves from a done status back to a not-done status. */
export function countReopens(changelog: Changelog | undefined, categories: Map<string, StatusCategory>): number {
  return reopenTimes(changelog, categories).length;
}

/** Blocker key -> latest time an "is blocked by" link to it was made. */
export function linkTimes(changelog: Changelog | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const h of changelog?.histories ?? []) {
    for (const item of h.items) {
      if (item.field !== 'Link' || !item.to || !/blocked by/i.test(readableTo(item))) continue;
      const prev = out.get(item.to);
      if (!prev || Date.parse(h.created) > Date.parse(prev)) out.set(item.to, h.created);
    }
  }
  return out;
}

/** Latest time this release was added to the ticket's Fix Version. */
export function addedToReleaseAt(changelog: Changelog | undefined, versionId: string): string | null {
  let latest: string | null = null;
  for (const h of changelog?.histories ?? []) {
    for (const item of h.items) {
      if (item.field === 'Fix Version' && item.to === versionId && (!latest || h.created > latest)) latest = h.created;
    }
  }
  return latest;
}

export function toSnapshot(
  raw: { key: string; fields: ReleaseIssueFields; changelog?: Changelog },
  versionId: string,
  categories: Map<string, StatusCategory>,
): IssueSnapshot {
  const { key, fields, changelog } = raw;
  const linked = linkTimes(changelog);
  const reopened = reopenTimes(changelog, categories);
  return {
    key,
    summary: fields.summary,
    statusName: fields.status.name,
    statusCategory: toCategory(fields.status.statusCategory.key),
    assigneeName: fields.assignee?.displayName ?? null,
    created: fields.created,
    updated: fields.updated,
    resolved: fields.resolutiondate,
    blockedBy: blockersOf(fields.issuelinks).map((b) => (linked.has(b.key) ? { ...b, linkedAt: linked.get(b.key)! } : b)),
    reopenCount: reopened.length,
    addedToReleaseAt: addedToReleaseAt(changelog, versionId),
    ...(reopened.length > 0 && { reopenedAt: reopened }),
  };
}

/** The team's days off, from the project property Shipcast keeps them in: valid days, once each, in order. */
export function parseDaysOff(value: unknown): DayString[] {
  const days = (value as { days?: unknown } | null)?.days;
  if (!Array.isArray(days)) return [];
  return [...new Set(days.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
}

/** Open blockers of unfinished tickets that belong to other projects, by project key. */
export function outsideBlockers(issues: IssueSnapshot[], projectKey: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const issue of issues) {
    if (issue.statusCategory === 'done') continue;
    for (const b of issue.blockedBy) {
      const project = b.key.slice(0, b.key.lastIndexOf('-'));
      if (b.done || project === projectKey) continue;
      const keys = out.get(project) ?? [];
      if (!keys.includes(b.key)) out.set(project, [...keys, b.key]);
    }
  }
  return out;
}
