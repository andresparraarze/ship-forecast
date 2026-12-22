// Reads what the forecast needs from Jira's REST API.
//
// Every function takes a `JiraRequester`, so the same code runs as the user
// (UI resolvers: people only see tickets they can see) or as the app
// (Rovo / MCP actions, where asUser() can fail without user consent).

import api, { route } from '@forge/api';
import { callDayFor, type TrackRecordData } from '../engine/replay';
import type { DayString, ForecastData, IssueSnapshot, OtherTeam, OutsideBlocker, RecentDone, ReleaseInfo, StatusCategory } from '../engine/types';
import { outsideBlockers, parseDaysOff, toCategory, toSnapshot, type Changelog, type ReleaseIssueFields } from './parse';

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

/** The replay ("How we got here") looks back at most 8 weeks; finished tickets from this far back cover it. */
const TIMELINE_DONE_DAYS = 60;
/** Pace history for the replay: today's 12 weeks plus the 8 weeks it can look back. */
export const TIMELINE_HISTORY_DAYS = HISTORY_DAYS + 56;

/** What the replay needs beyond the page's data: every ticket finished in the release lately, and longer pace history. */
export async function getTimelineData(
  jira: JiraRequester,
  projectKey: string,
  versionId: string,
): Promise<{ done: RecentDone[]; historyResolved: string[]; historyDays: number }> {
  const [raw, categories, historyResolved] = await Promise.all([
    searchAll<ReleaseIssueFields>(
      jira,
      `fixVersion = ${versionId} AND statusCategory = Done AND resolved >= -${TIMELINE_DONE_DAYS}d ORDER BY key ASC`,
      ['summary', 'status', 'assignee', 'created', 'updated', 'resolutiondate', 'issuelinks'],
      'changelog',
    ),
    statusCategories(jira),
    getResolvedHistory(jira, projectKey, TIMELINE_HISTORY_DAYS),
  ]);
  const done = raw
    .map((r) => toSnapshot(r, versionId, categories))
    .filter((t): t is IssueSnapshot & { resolved: string } => t.resolved !== null)
    .map((t) => ({ key: t.key, created: t.created, resolved: t.resolved, addedToReleaseAt: t.addedToReleaseAt }));
  return { done, historyResolved, historyDays: TIMELINE_HISTORY_DAYS };
}

// ---------- Throughput history ----------

const HISTORY_MARGIN_DAYS = 7;

/** Resolution timestamps of every project ticket finished in the last `days` days (default HISTORY_DAYS), and a margin before. */
export async function getResolvedHistory(jira: JiraRequester, projectKey: string, days = HISTORY_DAYS): Promise<string[]> {
  // A week more than asked: "-84d" is a time of day, so it would cut the window's first day short, and
  // weekend work just before the window counts toward its first Monday. The engine leaves out the rest.
  const raw = await searchAll<{ resolutiondate: string | null }>(
    jira,
    `project = "${projectKey}" AND statusCategory = Done AND resolved >= -${days + HISTORY_MARGIN_DAYS}d ORDER BY resolved ASC`,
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

// ---------- Days off ----------

/** Days off live in a Jira project property, so they stay with the project and the app stores nothing. */
const DAYS_OFF_PROPERTY = 'shipcast-days-off';

export async function getDaysOff(jira: JiraRequester, projectKey: string): Promise<DayString[]> {
  const res = await jira.requestJira(route`/rest/api/3/project/${projectKey}/properties/${DAYS_OFF_PROPERTY}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return []; // 404: none set yet. Anything else: forecast without them rather than fail.
  return parseDaysOff(((await res.json()) as { value?: unknown }).value);
}

/** Thrown when the person may not change the project's days off (they need to administer the project). */
export class DaysOffForbidden extends Error {}

export async function setDaysOff(jira: JiraRequester, projectKey: string, days: DayString[]): Promise<DayString[]> {
  const clean = parseDaysOff({ days });
  const res = await jira.requestJira(route`/rest/api/3/project/${projectKey}/properties/${DAYS_OFF_PROPERTY}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ days: clean }),
  });
  if (res.status === 401 || res.status === 403) throw new DaysOffForbidden('Only people who administer this project can change its days off.');
  if (!res.ok) throw new Error(`Couldn't save the days off (${res.status}).`);
  return clean;
}

// ---------- Other teams (storm fronts) ----------

/** At most this many other projects, and blockers per project, are forecast: enough for any real release. */
const MAX_OTHER_TEAMS = 3;
const MAX_BLOCKERS_PER_TEAM = 20;

/** Ids of every ticket matching `jql`, in order (ids only, so a long backlog is cheap). */
async function idsOf(jira: JiraRequester, jql: string): Promise<string[]> {
  const ids: string[] = [];
  let nextPageToken: string | undefined;
  for (let page = 0; page < MAX_ID_PAGES; page++) {
    const res = await search<unknown>(jira, { jql, fields: ['id'], maxResults: ID_PAGE_SIZE, ...(nextPageToken && { nextPageToken }) });
    ids.push(...res.issues.map((i) => i.id));
    if (res.isLast || !res.nextPageToken) break;
    nextPageToken = res.nextPageToken;
  }
  return ids;
}

/**
 * For each other project whose tickets block open work in the release: its pace, its work
 * in progress and where each blocker sits in its backlog. Tickets the person can't see
 * are left out (the release then shows them as plainly "blocked", without a forecast).
 */
export async function getOtherTeams(jira: JiraRequester, issues: IssueSnapshot[], projectKey: string): Promise<OtherTeam[]> {
  const groups = [...outsideBlockers(issues, projectKey)].slice(0, MAX_OTHER_TEAMS);
  const teams = await Promise.all(
    groups.map(async ([otherKey, keys]): Promise<OtherTeam | null> => {
      type Fields = { summary: string; status: { statusCategory: { key: string } }; project: { key: string; name: string } };
      const find = (list: string[]) =>
        search<Fields>(jira, { jql: `key in (${list.join(',')})`, fields: ['summary', 'status', 'project'], maxResults: MAX_BLOCKERS_PER_TEAM }).then(
          (r) => r.issues,
        );
      // Jira rejects the whole query if one key can't be seen; then look them up one by one.
      const wanted = keys.slice(0, MAX_BLOCKERS_PER_TEAM);
      const found = await find(wanted).catch(async () =>
        (await Promise.all(wanted.map((k) => find([k]).catch(() => [])))).flat(),
      );
      const visible = found.filter((i) => i.fields.project.key === otherKey);
      if (visible.length === 0) return null;

      const project = `project = "${otherKey}"`;
      const [historyResolved, firstResolved, inProgress, todo] = await Promise.all([
        getResolvedHistory(jira, otherKey),
        getFirstResolved(jira, otherKey),
        // Counted exactly: Jira's approximate count can lag, and one ticket here moves the forecast by several points.
        idsOf(jira, `${project} AND statusCategory = "In Progress"`).then((ids) => ids.length),
        idsOf(jira, `${project} AND statusCategory = "To Do" ORDER BY Rank ASC`),
      ]);
      const place = new Map(todo.map((id, i) => [id, i]));
      const blockers: OutsideBlocker[] = visible.map((i) => ({
        key: i.key,
        summary: i.fields.summary,
        statusCategory: toCategory(i.fields.status.statusCategory.key),
        // A To Do blocker missing from the list (paged past the cap) goes to the back of the line.
        ahead: place.get(i.id) ?? todo.length,
      }));
      return { projectKey: otherKey, projectName: visible[0].fields.project.name, historyResolved, firstResolved, inProgress, blockers };
    }),
  );
  return teams.filter((t): t is OtherTeam => t !== null);
}

// ---------- All together ----------

export async function getForecastData(
  jira: JiraRequester,
  projectKey: string,
  versionId: string,
  now: Date = new Date(),
): Promise<ForecastData> {
  const [release, { issues, doneCount, recentlyDone }, historyResolved, firstResolved, daysOff] = await Promise.all([
    getRelease(jira, versionId),
    getReleaseIssues(jira, versionId),
    getResolvedHistory(jira, projectKey),
    getFirstResolved(jira, projectKey),
    getDaysOff(jira, projectKey),
  ]);
  // Needs the release's tickets first: only other teams that something here waits on.
  const otherTeams = await getOtherTeams(jira, issues, projectKey);
  return {
    release,
    issues,
    doneCount,
    recentlyDone,
    historyResolved,
    firstResolved,
    historyDays: HISTORY_DAYS,
    now: now.toISOString(),
    daysOff,
    otherTeams,
  };
}

/** Posts a plain-text comment on a ticket, as whoever `jira` acts for. */
export async function addComment(jira: JiraRequester, issueKey: string, text: string): Promise<{ id: string }> {
  const res = await jira.requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    }),
  });
  if (!res.ok) throw new CommentRefused(res.status);
  return { id: String(((await res.json()) as { id?: string }).id ?? '') };
}

/** Jira said no to a comment (usually: no permission to comment in that project). */
export class CommentRefused extends Error {
  constructor(public status: number) {
    super(`Jira refused the comment (${status}).`);
  }
}

/** A project's display name, e.g. "Payments". */
export async function getProjectName(jira: JiraRequester, projectKey: string): Promise<string> {
  const res = await jira.requestJira(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return projectKey;
  return ((await res.json()) as { name?: string }).name ?? projectKey;
}

/** The most releases the portfolio map shows. */
export const PORTFOLIO_MAX = 8;

/**
 * For the portfolio map: the projects the person can browse (most recently active first) that have an
 * unreleased version due today or later, with that soonest version; at most 8, soonest due first.
 */
export async function listPortfolio(
  jira: JiraRequester,
  today: DayString,
): Promise<{ projectKey: string; projectName: string; release: ReleaseInfo }[]> {
  const page = await getJson<{ values: { key: string; name: string }[] }>(
    jira,
    route`/rest/api/3/project/search?maxResults=50&orderBy=-lastIssueUpdatedTime`,
  );
  const found = await Promise.all(
    page.values.map(async (p) => {
      try {
        const next = (await listOpenReleases(jira, p.key)).find((r) => r.releaseDate && r.releaseDate >= today);
        return next ? { projectKey: p.key, projectName: p.name, release: next } : null;
      } catch {
        return null; // a project whose versions this person can't read is left off the map
      }
    }),
  );
  return found
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.release.releaseDate!.localeCompare(b.release.releaseDate!))
    .slice(0, PORTFOLIO_MAX);
}
