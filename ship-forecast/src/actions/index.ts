// Rovo actions, also exposed as MCP tools (see rovo:mcp in manifest.yml).
//
// Access: we read Jira as the person asking. External MCP clients can lack the
// per-user consent asUser() needs, so we then fall back to the app's own access
// (asApp), but only after Jira confirms that person may browse the project.

import api, { route } from '@forge/api';
import { planScopeCut } from '../engine/cut';
import { forecastRelease } from '../engine/forecast';
import { describeReplay, describeTrackRecord } from '../engine/narrate';
import { replayAll } from '../engine/replay';
import type { ReleaseInfo } from '../engine/types';
import { changeSince } from '../engine/warning';
import { addComment, CommentRefused, getForecastData, getProjectName, getTrackRecordData, listOpenReleases, type JiraRequester } from '../jira/client';
import {
  forecastAnswer,
  localNoon,
  moveAnswer,
  noticeFor,
  parseTicketKeys,
  pickNextRelease,
  pickRelease,
  risksAnswer,
  scopeCutAnswer,
  splitMovable,
  suggestAnswer,
} from './logic';

interface ActionPayload {
  projectKey?: string;
  release?: string;
  ticketKeys?: string;
  toRelease?: string;
  ticket?: string;
  context?: { jira?: { projectKey?: string }; accountId?: string };
}

interface ActionContext {
  principal?: { accountId?: string };
  accountId?: string;
}

class Refusal extends Error {}

type Permission = 'BROWSE_PROJECTS' | 'EDIT_ISSUES' | 'ADD_COMMENTS';

interface Access {
  jira: JiraRequester;
  /** The asking person's Jira time zone, if known. */
  timeZone?: string;
  /** Throws a Refusal unless the asking user has `permission` in every listed project id. */
  assertCan: (permission: Permission, projectIds: string[]) => Promise<void>;
  /** Project ids (from the list) the asking user may browse. */
  browsable: (projectIds: string[]) => Promise<Set<string>>;
}

async function accessFor(payload: ActionPayload, context: ActionContext | undefined): Promise<Access> {
  try {
    const me = await api.asUser().requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } });
    if (me.ok) {
      const { timeZone } = (await me.json()) as { timeZone?: string };
      // Jira enforces the user's own permissions on every call.
      return { jira: api.asUser(), timeZone, assertCan: async () => {}, browsable: async (ids) => new Set(ids) };
    }
  } catch {
    // No user consent for this client: fall through to app access with explicit checks.
  }

  const accountId = context?.principal?.accountId ?? context?.accountId ?? payload.context?.accountId;
  if (!accountId) throw new Refusal("I couldn't confirm who is asking, so I can't read Jira for you.");

  const allowed = async (permission: Permission, projectIds: string[]) => {
    if (projectIds.length === 0) return new Set<string>();
    const res = await api.asApp().requestJira(route`/rest/api/3/permissions/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        accountId,
        projectPermissions: [{ permissions: [permission], projects: projectIds.map(Number) }],
      }),
    });
    if (!res.ok) throw new Refusal("I couldn't confirm your access to this project, so I won't share its data.");
    const body = (await res.json()) as { projectPermissions?: { permission: string; projects?: number[] }[] };
    return new Set((body.projectPermissions?.[0]?.projects ?? []).map(String));
  };
  const browsable = (projectIds: string[]) => allowed('BROWSE_PROJECTS', projectIds);
  const who = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`, { headers: { Accept: 'application/json' } });
  const timeZone = who.ok ? ((await who.json()) as { timeZone?: string }).timeZone : undefined;
  return {
    jira: api.asApp(),
    timeZone,
    browsable,
    assertCan: async (permission, ids) => {
      const ok = await allowed(permission, ids);
      if (!ids.every((id) => ok.has(id)))
        throw new Refusal(
          permission === 'EDIT_ISSUES'
            ? "You don't have permission to edit tickets in that project."
            : permission === 'ADD_COMMENTS'
              ? "You don't have permission to comment in that team's project."
              : "You don't have access to that project.",
        );
    },
  };
}

const clean = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : undefined);

async function getJson<T>(jira: JiraRequester, r: ReturnType<typeof route>): Promise<T> {
  const res = await jira.requestJira(r, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Refusal(`Jira said ${res.status} for that request.`);
  return (await res.json()) as T;
}

/** Works out which project and release the question is about. */
interface Target {
  projectKey: string;
  projectId: string;
  release: ReleaseInfo;
  releases: ReleaseInfo[];
}

async function resolveTarget(access: Access, payload: ActionPayload): Promise<Target> {
  const projectKey = clean(payload.projectKey)?.toUpperCase() ?? clean(payload.context?.jira?.projectKey);
  const query = clean(payload.release);

  if (projectKey) {
    const project = await getJson<{ id: string; key: string }>(access.jira, route`/rest/api/3/project/${projectKey}`);
    await access.assertCan('BROWSE_PROJECTS', [project.id]);
    const releases = await listOpenReleases(access.jira, project.key);
    const picked = pickRelease(releases, query);
    if ('error' in picked) throw new Refusal(`${project.key}: ${picked.error}`);
    return { projectKey: project.key, projectId: project.id, release: picked, releases };
  }

  if (!query) throw new Refusal('Which project and release? For example: project PAY, release "v2.0 Launch".');

  // No project given: look for the release name across projects the person can see.
  const page = await getJson<{ values: { id: string; key: string }[] }>(access.jira, route`/rest/api/3/project/search?maxResults=50`);
  const allowed = await access.browsable(page.values.map((p) => p.id));
  const projects = page.values.filter((p) => allowed.has(p.id));
  const matches = (
    await Promise.all(
      projects.map(async (p): Promise<Target | null> => {
        const releases = await listOpenReleases(access.jira, p.key);
        const picked = pickRelease(releases, query);
        return 'error' in picked ? null : { projectKey: p.key, projectId: p.id, release: picked, releases };
      }),
    )
  ).filter((m): m is Target => m !== null);

  if (matches.length === 1) return matches[0];
  if (matches.length === 0) throw new Refusal(`I couldn't find an open release called "${query}". Which project is it in?`);
  throw new Refusal(
    `"${query}" matches releases in several projects: ${matches.map((m) => `${m.projectKey} ${m.release.name}`).join(', ')}. Which project?`,
  );
}

/** Runs an action body, turning refusals and failures into a plain answer the agent can relay. */
async function run<T>(fn: () => Promise<T>): Promise<T | { answer: string }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Refusal) return { answer: e.message };
    console.error('Shipcast action failed', e);
    return { answer: 'Shipcast hit an error reading Jira. Try again in a moment.' };
  }
}

async function load(payload: ActionPayload, context: ActionContext | undefined) {
  const access = await accessFor(payload, context);
  const target = await resolveTarget(access, payload);
  const data = await getForecastData(access.jira, target.projectKey, target.release.id);
  // Count days from the person's own "today", matching what the project page shows them.
  return { access, target, data: { ...data, now: localNoon(access.timeZone) }, release: data.release };
}

export const getReleaseForecast = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const { data, release } = await load(payload, context);
    const forecast = forecastRelease(data);
    return forecastAnswer(forecast, release, changeSince(data, forecast));
  });

export const listReleaseRisks = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const { data, release } = await load(payload, context);
    return risksAnswer(forecastRelease(data), release);
  });

export const simulateScopeCut = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const asked = parseTicketKeys(payload.ticketKeys);
    if (asked.length === 0) throw new Refusal('Which tickets should I leave out? For example: PAY-154, PAY-155.');
    const { data, release } = await load(payload, context);
    const open = new Set(data.issues.filter((i) => i.statusCategory !== 'done').map((i) => i.key));
    const cut = asked.filter((k) => open.has(k));
    const unknown = asked.filter((k) => !open.has(k));
    return scopeCutAnswer(forecastRelease(data), forecastRelease(data, { excludeKeys: cut }), release, cut, unknown);
  });

export const suggestScopeCut = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const { data, release, target } = await load(payload, context);
    return suggestAnswer(planScopeCut(data), release, pickNextRelease(target.releases, release.id));
  });

/** The most tickets one call may move: a guard against a runaway request. */
const MAX_MOVE = 10;

/**
 * The one action that changes Jira: moves open tickets from a release to a later
 * one (their fix version). Rovo asks the person to confirm before it runs.
 */
export const moveTicketsToRelease = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const asked = parseTicketKeys(payload.ticketKeys);
    if (asked.length === 0) throw new Refusal('Which tickets should I move? For example: PAY-154, PAY-155.');
    if (asked.length > MAX_MOVE) throw new Refusal(`I move at most ${MAX_MOVE} tickets at a time.`);

    const { access, target, data, release } = await load(payload, context);
    await access.assertCan('EDIT_ISSUES', [target.projectId]);

    const others = target.releases.filter((r) => r.id !== release.id);
    let to: ReleaseInfo | null;
    if (clean(payload.toRelease)) {
      const picked = pickRelease(others, payload.toRelease);
      if ('error' in picked) throw new Refusal(`Moving to: ${picked.error}`);
      to = picked;
    } else to = pickNextRelease(target.releases, release.id);
    if (!to) throw new Refusal(`There is no later release in ${target.projectKey} to move tickets to; create one first.`);

    const { movable, skipped } = splitMovable(data.issues, asked);
    const results = await Promise.all(
      movable.map(async (key) => {
        const res = await access.jira.requestJira(route`/rest/api/3/issue/${key}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ update: { fixVersions: [{ remove: { id: release.id } }, { add: { id: to.id } }] } }),
        });
        return { key, ok: res.ok, status: res.status };
      }),
    );
    const moved = results.filter((r) => r.ok).map((r) => r.key);
    for (const r of results.filter((x) => !x.ok)) skipped.push(`Jira refused to move ${r.key} (${r.status})`);

    const after = forecastRelease({ ...data, issues: data.issues.filter((i) => !moved.includes(i.key)) });
    return {
      answer: moveAnswer(moved, skipped, release, to, after),
      release: release.name,
      movedTo: to.name,
      moved,
      notMoved: skipped,
      chanceNow: after.chanceByDue === null ? null : Math.round(after.chanceByDue * 100),
    };
  });

/**
 * Posts one comment on another team's ticket the release is waiting on. Only a current storm front
 * qualifies. Rovo asks the person to confirm before it runs.
 */
export const tellBlockingTeam = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const [asked] = parseTicketKeys(payload.ticket);
    if (!asked) throw new Refusal('Which ticket is the release waiting on? For example: PLTF-71.');
    const { access, target, data } = await load(payload, context);
    const notice = noticeFor(data, asked, { projectName: await getProjectName(access.jira, target.projectKey), pageUrl: null });
    if (typeof notice === 'string') throw new Refusal(notice);
    const blocker = await getJson<{ fields: { project: { id: string } } }>(access.jira, route`/rest/api/3/issue/${notice.ticket}?fields=project`);
    await access.assertCan('ADD_COMMENTS', [blocker.fields.project.id]);
    try {
      const { id } = await addComment(access.jira, notice.ticket, notice.text);
      return { answer: `Posted on ${notice.ticket}: "${notice.text}"`, ticket: notice.ticket, commentId: id };
    } catch (e) {
      if (e instanceof CommentRefused) throw new Refusal(`Jira didn't let you comment on ${notice.ticket}.`);
      throw e;
    }
  });

/** How well the forecast would have called the project's last few releases. */
export const getTrackRecord = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const access = await accessFor(payload, context);
    const projectKey = clean(payload.projectKey)?.toUpperCase() ?? clean(payload.context?.jira?.projectKey);
    if (!projectKey) throw new Refusal('Which project? For example: PAY.');
    const project = await getJson<{ id: string; key: string }>(access.jira, route`/rest/api/3/project/${projectKey}`);
    await access.assertCan('BROWSE_PROJECTS', [project.id]);
    const replays = replayAll(await getTrackRecordData(access.jira, project.key));
    return {
      answer: [describeTrackRecord(replays), ...replays.map((r) => {
        const extra = r.addedLater > 0 ? ` ${r.addedLater} ticket${r.addedLater === 1 ? ' was' : 's were'} added after that point.` : '';
        return describeReplay(r) + extra;
      })].join(' '),
      project: project.key,
      releases: replays.map((r) => ({
        release: r.release,
        forecastMostLikely: r.p50,
        forecast85PercentSure: r.p85,
        actualFinish: r.actualFinish,
        workingDaysOff: r.errorDays,
        addedAfterForecast: r.addedLater,
      })),
    };
  });
