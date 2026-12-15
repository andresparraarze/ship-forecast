// Reads what the forecast needs from Jira's REST API.
//
// Every function takes a `JiraRequester`, so the same code runs as the user
// (UI resolvers: people only see tickets they can see) or as the app
// (Rovo / MCP actions, where asUser() can fail without user consent).

import api, { route } from '@forge/api';
import type {
  BlockerRef,
  ForecastData,
  IssueSnapshot,
  ReleaseInfo,
  StatusCategory,
} from '../engine/types';

/** The one method we use; both api.asUser() and api.asApp() provide it. */
export type JiraRequester = Pick<ReturnType<typeof api.asApp>, 'requestJira'>;

export const asUser = (): JiraRequester => api.asUser();
export const asApp = (): JiraRequester => api.asApp();

/** History window used for throughput: 12 weeks. */
export const HISTORY_DAYS = 84;

const PAGE_SIZE = 100;
/** Safety cap so a huge project can't blow the function's time budget. */
const MAX_PAGES = 20;

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: string;
}

async function getJson<T>(jira: JiraRequester, r: ReturnType<typeof route>, init: RequestOptions = {}): Promise<T> {
  const res = await jira.requestJira(r, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira request failed (${res.status}): ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

// ---------- Releases (Jira "versions") ----------

interface JiraVersion {
  id: string;
  name: string;
  released: boolean;
  archived: boolean;
  releaseDate?: string;
  startDate?: string;
}

export function toReleaseInfo(v: JiraVersion): ReleaseInfo {
  return {
    id: v.id,
    name: v.name,
    releaseDate: v.releaseDate ?? null,
    startDate: v.startDate ?? null,
    released: v.released,
  };
}

/** Unreleased, unarchived versions of a project, soonest due date first. */
export async function listOpenReleases(jira: JiraRequester, projectKey: string): Promise<ReleaseInfo[]> {
  const versions = await getJson<JiraVersion[]>(jira, route`/rest/api/3/project/${projectKey}/versions`);
  return versions
    .filter((v) => !v.released && !v.archived)
    .map(toReleaseInfo)
    .sort((a, b) => (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999'));
}

export async function getRelease(jira: JiraRequester, versionId: string): Promise<ReleaseInfo> {
  return toReleaseInfo(await getJson<JiraVersion>(jira, route`/rest/api/3/version/${versionId}`));
}

// ---------- Search (new /search/jql endpoint; the old /search is retired) ----------

interface SearchPage<F> {
  issues: { key: string; fields: F; changelog?: Changelog }[];
  nextPageToken?: string;
  isLast?: boolean;
}

async function searchAll<F>(
  jira: JiraRequester,
  jql: string,
  fields: string[],
  expand?: string,
): Promise<SearchPage<F>['issues']> {
  const out: SearchPage<F>['issues'] = [];
  let nextPageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body: Record<string, unknown> = { jql, fields, maxResults: PAGE_SIZE };
    if (expand) body.expand = expand;
    if (nextPageToken) body.nextPageToken = nextPageToken;
    const res = await getJson<SearchPage<F>>(jira, route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    out.push(...res.issues);
    if (res.isLast || !res.nextPageToken) break;
    nextPageToken = res.nextPageToken;
  }
  return out;
}

// ---------- Release issues ----------

interface StatusField {
  name: string;
  statusCategory: { key: string };
}

interface IssueLink {
  type: { inward: string; outward: string };
  inwardIssue?: { key: string; fields: { status: StatusField } };
  outwardIssue?: { key: string; fields: { status: StatusField } };
}

interface ReleaseIssueFields {
  summary: string;
  status: StatusField;
  assignee: { displayName: string } | null;
  created: string;
  updated: string;
  resolutiondate: string | null;
  issuelinks?: IssueLink[];
}

interface ChangelogItem {
  field: string;
  fieldId?: string;
  from: string | null;
  fromString: string | null;
  to: string | null;
  toString: string | null;
}

interface Changelog {
  histories: { created: string; items: ChangelogItem[] }[];
}

function toCategory(key: string): StatusCategory {
  if (key === 'done') return 'done';
  if (key === 'indeterminate') return 'indeterminate';
  return 'new';
}

/** Map of status id -> category key, used to spot "reopened" transitions in changelogs. */
async function statusCategories(jira: JiraRequester): Promise<Map<string, StatusCategory>> {
  const statuses = await getJson<{ id: string; statusCategory: { key: string } }[]>(jira, route`/rest/api/3/status`);
  return new Map(statuses.map((s) => [s.id, toCategory(s.statusCategory.key)]));
}

export function blockersOf(links: IssueLink[] | undefined): BlockerRef[] {
  // A blocker shows up as an inward link whose inward text is "is blocked by".
  return (links ?? [])
    .filter((l) => l.inwardIssue && /blocked by/i.test(l.type.inward))
    .map((l) => ({
      key: l.inwardIssue!.key,
      done: l.inwardIssue!.fields.status.statusCategory.key === 'done',
    }));
}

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

export function addedToReleaseAt(changelog: Changelog | undefined, versionId: string): string | null {
  let latest: string | null = null;
  for (const h of changelog?.histories ?? []) {
    for (const item of h.items) {
      if (item.field === 'Fix Version' && item.to === versionId) {
        if (!latest || h.created > latest) latest = h.created;
      }
    }
  }
  return latest;
}

export async function getReleaseIssues(jira: JiraRequester, versionId: string): Promise<IssueSnapshot[]> {
  const [raw, categories] = await Promise.all([
    searchAll<ReleaseIssueFields>(
      jira,
      `fixVersion = ${versionId} ORDER BY key ASC`,
      ['summary', 'status', 'assignee', 'created', 'updated', 'resolutiondate', 'issuelinks'],
      'changelog',
    ),
    statusCategories(jira),
  ]);
  return raw.map(({ key, fields, changelog }) => ({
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
  }));
}

// ---------- Throughput history ----------

/** Resolution timestamps of every project ticket finished in the last HISTORY_DAYS days. */
export async function getResolvedHistory(jira: JiraRequester, projectKey: string): Promise<string[]> {
  const raw = await searchAll<{ resolutiondate: string | null }>(
    jira,
    `project = "${projectKey}" AND statusCategory = Done AND resolved >= -${HISTORY_DAYS}d ORDER BY resolved ASC`,
    ['resolutiondate'],
  );
  return raw.map((i) => i.fields.resolutiondate).filter((d): d is string => !!d);
}

// ---------- All together ----------

export async function getForecastData(
  jira: JiraRequester,
  projectKey: string,
  versionId: string,
  now: Date = new Date(),
): Promise<ForecastData> {
  const [release, issues, historyResolved] = await Promise.all([
    getRelease(jira, versionId),
    getReleaseIssues(jira, versionId),
    getResolvedHistory(jira, projectKey),
  ]);
  return { release, issues, historyResolved, historyDays: HISTORY_DAYS, now: now.toISOString() };
}
