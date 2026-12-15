// Pure helpers that flatten Jira REST JSON into the engine's shapes.
// No Forge imports here, so these are unit-tested directly.
import type { BlockerRef, IssueSnapshot, StatusCategory } from '../engine/types';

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

/** Number of moves from a done status back to a not-done status. */
export function countReopens(changelog: Changelog | undefined, categories: Map<string, StatusCategory>): number {
  let n = 0;
  for (const h of changelog?.histories ?? []) {
    for (const item of h.items) {
      if (item.field !== 'status' || !item.from || !item.to) continue;
      if (categories.get(item.from) === 'done' && categories.get(item.to) !== 'done') n++;
    }
  }
  return n;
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
  return {
    key,
    summary: fields.summary,
    statusName: fields.status.name,
    statusCategory: toCategory(fields.status.statusCategory.key),
    assigneeName: fields.assignee?.displayName ?? null,
    created: fields.created,
    updated: fields.updated,
    resolved: fields.resolutiondate,
    blockedBy: blockersOf(fields.issuelinks),
    reopenCount: countReopens(changelog, categories),
    addedToReleaseAt: addedToReleaseAt(changelog, versionId),
  };
}
