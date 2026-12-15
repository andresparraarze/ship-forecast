// Reads what the forecast needs from Jira's REST API.
//
// Every function takes a `JiraRequester`, so the same code runs as the user
// (UI resolvers: people only see tickets they can see) or as the app
// (Rovo / MCP actions, where asUser() can fail without user consent).

import api, { route } from '@forge/api';
import type { ForecastData, IssueSnapshot, ReleaseInfo, StatusCategory } from '../engine/types';
import { toCategory, toSnapshot, type Changelog, type ReleaseIssueFields } from './parse';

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

/** Map of status id -> category, used to spot "reopened" transitions in changelogs. */
async function statusCategories(jira: JiraRequester): Promise<Map<string, StatusCategory>> {
  const statuses = await getJson<{ id: string; statusCategory: { key: string } }[]>(jira, route`/rest/api/3/status`);
  return new Map(statuses.map((s) => [s.id, toCategory(s.statusCategory.key)]));
}

async function approximateCount(jira: JiraRequester, jql: string): Promise<number> {
  const res = await getJson<{ count: number }>(jira, route`/rest/api/3/search/approximate-count`, {
    method: 'POST',
    body: JSON.stringify({ jql }),
  });
  return res.count;
}

/**
 * Unfinished tickets in full (with changelog for reopens and late additions),
 * plus only a count of finished ones: big releases stay fast.
 */
export async function getReleaseIssues(
  jira: JiraRequester,
  versionId: string,
): Promise<{ issues: IssueSnapshot[]; doneCount: number }> {
  const [raw, categories, doneCount] = await Promise.all([
    searchAll<ReleaseIssueFields>(
      jira,
      `fixVersion = ${versionId} AND statusCategory != Done ORDER BY key ASC`,
      ['summary', 'status', 'assignee', 'created', 'updated', 'resolutiondate', 'issuelinks'],
      'changelog',
    ),
    statusCategories(jira),
    approximateCount(jira, `fixVersion = ${versionId} AND statusCategory = Done`),
  ]);
  return { issues: raw.map((r) => toSnapshot(r, versionId, categories)), doneCount };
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
  const [release, { issues, doneCount }, historyResolved] = await Promise.all([
    getRelease(jira, versionId),
    getReleaseIssues(jira, versionId),
    getResolvedHistory(jira, projectKey),
  ]);
  return { release, issues, doneCount, historyResolved, historyDays: HISTORY_DAYS, now: now.toISOString() };
}
