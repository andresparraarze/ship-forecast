// Reads what the forecast needs from Jira's REST API.
//
// Every function takes a `JiraRequester`, so the same code runs as the user
// (UI resolvers: people only see tickets they can see) or as the app
// (Rovo / MCP actions, where asUser() can fail without user consent).

import api, { route } from '@forge/api';
import { callDayFor, type TrackRecordData } from '../engine/replay';
import type { ForecastData, IssueSnapshot, RecentDone, ReleaseInfo, StatusCategory } from '../engine/types';
import { toCategory, toSnapshot, type Changelog, type ReleaseIssueFields } from './parse';

/** The one method we use; both api.asUser() and api.asApp() provide it. */
export type JiraRequester = Pick<ReturnType<typeof api.asApp>, 'requestJira'>;

export const asUser = (): JiraRequester => api.asUser();
export const asApp = (): JiraRequester => api.asApp();

/** History window used for throughput: 12 weeks. */
export const HISTORY_DAYS = 84;

/** Jira returns up to 5,000 ids per page when only `id` is asked for... */
const ID_PAGE_SIZE = 5000;
/** ...but at most 100 tickets per page with any other field, so details come in batches. */
const DETAIL_BATCH = 100;
/** Detail batches in flight at once: fast, without tripping Jira's rate limits. */
const CONCURRENCY = 6;
/** Safety cap (20,000 tickets) so a huge project can't blow the function's time budget. */
const MAX_ID_PAGES = 4;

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

/** Released versions that had a due date, most recent first. */
export async function listReleasedVersions(jira: JiraRequester, projectKey: string, limit: number): Promise<ReleaseInfo[]> {
  const versions = await getJson<JiraVersion[]>(jira, route`/rest/api/3/project/${projectKey}/versions`);
  return versions
    .filter((v) => v.released && v.releaseDate)
    .map(toReleaseInfo)
    .sort((a, b) => b.releaseDate!.localeCompare(a.releaseDate!))
    .slice(0, limit);
}

export async function getRelease(jira: JiraRequester, versionId: string): Promise<ReleaseInfo> {
  return toReleaseInfo(await getJson<JiraVersion>(jira, route`/rest/api/3/version/${versionId}`));
}

// ---------- Search (new /search/jql endpoint; the old /search is retired) ----------

interface SearchPage<F> {
  issues: { id: string; key: string; fields: F; changelog?: Changelog }[];
  nextPageToken?: string;
  isLast?: boolean;
}

function search<F>(jira: JiraRequester, body: Record<string, unknown>): Promise<SearchPage<F>> {
  return getJson<SearchPage<F>>(jira, route`/rest/api/3/search/jql`, { method: 'POST', body: JSON.stringify(body) });
}

/**
 * Every ticket matching `jql`, in the search's order. Paging 100 at a time is slow
 * for big releases (one round trip after another), so this first collects the ids
 * in pages of 5,000, then loads the fields in parallel batches of 100.
 */
export async function searchAll<F>(
  jira: JiraRequester,
  jql: string,
  fields: string[],
  expand?: string,
): Promise<SearchPage<F>['issues']> {
  const ids: string[] = [];
  let nextPageToken: string | undefined;
  for (let page = 0; page < MAX_ID_PAGES; page++) {
    const res = await search<unknown>(jira, { jql, fields: ['id'], maxResults: ID_PAGE_SIZE, ...(nextPageToken && { nextPageToken }) });
    ids.push(...res.issues.map((i) => i.id));
    if (res.isLast || !res.nextPageToken) break;
    nextPageToken = res.nextPageToken;
  }

  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += DETAIL_BATCH) batches.push(ids.slice(i, i + DETAIL_BATCH));
  const byId = new Map<string, SearchPage<F>['issues'][number]>();
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      const res = await search<F>(jira, {
        jql: `id in (${batch.join(',')})`,
        fields,
        maxResults: DETAIL_BATCH,
        ...(expand && { expand }),
      });
      for (const issue of res.issues) byId.set(issue.id, issue);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker));
  return ids.map((id) => byId.get(id)).filter((i): i is SearchPage<F>['issues'][number] => !!i);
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

/** Finished tickets from this many days back are listed (the storm warning looks one week back). */
const RECENT_DONE_DAYS = 14;

/**
 * Unfinished tickets in full (with changelog for reopens and late additions),
 * plus only a count of finished ones (and a short list of the latest): big releases stay fast.
 */
export async function getReleaseIssues(
  jira: JiraRequester,
  versionId: string,
): Promise<{ issues: IssueSnapshot[]; doneCount: number; recentlyDone: RecentDone[] }> {
  const fields = ['summary', 'status', 'assignee', 'created', 'updated', 'resolutiondate', 'issuelinks'];
  const [raw, recentRaw, categories, doneCount] = await Promise.all([
    searchAll<ReleaseIssueFields>(jira, `fixVersion = ${versionId} AND statusCategory != Done ORDER BY key ASC`, fields, 'changelog'),
    // Finished lately: lets the storm warning rebuild the forecast as it stood a week ago.
    searchAll<ReleaseIssueFields>(
      jira,
      `fixVersion = ${versionId} AND statusCategory = Done AND resolved >= -${RECENT_DONE_DAYS}d ORDER BY key ASC`,
      fields,
      'changelog',
    ),
    statusCategories(jira),
    approximateCount(jira, `fixVersion = ${versionId} AND statusCategory = Done`),
  ]);
  const recentlyDone = recentRaw
    .map((r) => toSnapshot(r, versionId, categories))
    .filter((t): t is IssueSnapshot & { resolved: string } => t.resolved !== null)
    .map((t) => ({ key: t.key, created: t.created, resolved: t.resolved, addedToReleaseAt: t.addedToReleaseAt }));
  return { issues: raw.map((r) => toSnapshot(r, versionId, categories)), doneCount, recentlyDone };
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

/** When the project first finished anything (null if never): young projects measure pace from there. */
export async function getFirstResolved(jira: JiraRequester, projectKey: string): Promise<string | null> {
  const res = await search<{ resolutiondate: string | null }>(jira, {
    jql: `project = "${projectKey}" AND resolved is not EMPTY ORDER BY resolved ASC`,
    fields: ['resolutiondate'],
    maxResults: 1,
  });
  return res.issues[0]?.fields.resolutiondate ?? null;
}

// ---------- Ticket panel ----------

interface FixVersion {
  id: string;
  released: boolean;
  archived: boolean;
  releaseDate?: string;
}

/** The open release a ticket belongs to: soonest due date first. */
function soonestOpen(versions: FixVersion[]): FixVersion | null {
  const open = versions.filter((v) => !v.released && !v.archived);
  return open.sort((a, b) => (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999'))[0] ?? null;
}

/**
 * Which release a ticket's panel should forecast: its own open release, or, for a
 * ticket outside any release (say, platform work), the release of the tickets it blocks.
 */
export async function releaseForIssue(
  jira: JiraRequester,
  issueKey: string,
): Promise<{ projectKey: string; versionId: string; viaBlocked: boolean } | null> {
  const issue = await getJson<{
    fields: {
      project: { key: string };
      fixVersions: FixVersion[];
      issuelinks?: { type: { outward: string }; outwardIssue?: { key: string } }[];
    };
  }>(jira, route`/rest/api/3/issue/${issueKey}?fields=project,fixVersions,issuelinks`);

  const own = soonestOpen(issue.fields.fixVersions ?? []);
  if (own) return { projectKey: issue.fields.project.key, versionId: own.id, viaBlocked: false };

  const blocked = (issue.fields.issuelinks ?? [])
    .filter((l) => l.outwardIssue && /blocks/i.test(l.type.outward))
    .map((l) => l.outwardIssue!.key);
  if (blocked.length === 0) return null;
  const res = await search<{ fixVersions: FixVersion[]; project: { key: string } }>(jira, {
    jql: `key in (${blocked.join(',')})`,
    fields: ['fixVersions', 'project'],
    maxResults: 50,
  });
  const candidates = res.issues
    .map((i) => ({ projectKey: i.fields.project.key, version: soonestOpen(i.fields.fixVersions ?? []) }))
    .filter((c): c is { projectKey: string; version: FixVersion } => c.version !== null)
    .sort((a, b) => (a.version.releaseDate ?? '9999').localeCompare(b.version.releaseDate ?? '9999'));
  return candidates[0] ? { projectKey: candidates[0].projectKey, versionId: candidates[0].version.id, viaBlocked: true } : null;
}

// ---------- Track record ----------

/** How many recent finished releases the Track record replays. */
export const TRACK_RECORD_RELEASES = 3;

export async function getTrackRecordData(jira: JiraRequester, projectKey: string): Promise<TrackRecordData> {
  const released = await listReleasedVersions(jira, projectKey, TRACK_RECORD_RELEASES);
  if (released.length === 0) return { releases: [], projectResolved: [], firstResolved: null, historyDays: HISTORY_DAYS };

  const earliestCall = released.map(callDayFor).sort()[0];
  const from = new Date(Date.parse(earliestCall) - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [releases, history, firstResolved] = await Promise.all([
    Promise.all(
      released.map(async (release) => ({
        release,
        tickets: (
          await searchAll<{ created: string; resolutiondate: string | null }>(jira, `fixVersion = ${release.id} ORDER BY key ASC`, [
            'created',
            'resolutiondate',
          ])
        ).map((i) => ({ key: i.key, created: i.fields.created, resolved: i.fields.resolutiondate })),
      })),
    ),
    searchAll<{ resolutiondate: string | null }>(
      jira,
      `project = "${projectKey}" AND resolved >= "${from}" ORDER BY resolved ASC`,
      ['resolutiondate'],
    ),
    getFirstResolved(jira, projectKey),
  ]);
  return {
    releases,
    projectResolved: history.map((i) => i.fields.resolutiondate).filter((d): d is string => !!d),
    firstResolved,
    historyDays: HISTORY_DAYS,
  };
}

// ---------- All together ----------

export async function getForecastData(
  jira: JiraRequester,
  projectKey: string,
  versionId: string,
  now: Date = new Date(),
): Promise<ForecastData> {
  const [release, { issues, doneCount, recentlyDone }, historyResolved, firstResolved] = await Promise.all([
    getRelease(jira, versionId),
    getReleaseIssues(jira, versionId),
    getResolvedHistory(jira, projectKey),
    getFirstResolved(jira, projectKey),
  ]);
  return { release, issues, doneCount, recentlyDone, historyResolved, firstResolved, historyDays: HISTORY_DAYS, now: now.toISOString() };
}
