// Rovo actions, also exposed as MCP tools (see rovo:mcp in manifest.yml).
//
// Access: we read Jira as the person asking. External MCP clients can lack the
// per-user consent asUser() needs, so we then fall back to the app's own access
// (asApp), but only after Jira confirms that person may browse the project.

import api, { route } from '@forge/api';
import { forecastRelease } from '../engine/forecast';
import type { ReleaseInfo } from '../engine/types';
import { getForecastData, listOpenReleases, type JiraRequester } from '../jira/client';
import { forecastAnswer, localNoon, parseTicketKeys, pickRelease, risksAnswer, scopeCutAnswer } from './logic';

interface ActionPayload {
  projectKey?: string;
  release?: string;
  ticketKeys?: string;
  context?: { jira?: { projectKey?: string }; accountId?: string };
}

interface ActionContext {
  principal?: { accountId?: string };
  accountId?: string;
}

class Refusal extends Error {}

interface Access {
  jira: JiraRequester;
  /** The asking person's Jira time zone, if known. */
  timeZone?: string;
  /** Throws a Refusal unless the asking user may browse every listed project id. */
  assertCanBrowse: (projectIds: string[]) => Promise<void>;
  /** Project ids (from the list) the asking user may browse. */
  browsable: (projectIds: string[]) => Promise<Set<string>>;
}

async function accessFor(payload: ActionPayload, context: ActionContext | undefined): Promise<Access> {
  try {
    const me = await api.asUser().requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } });
    if (me.ok) {
      const { timeZone } = (await me.json()) as { timeZone?: string };
      // Jira enforces the user's own permissions on every call.
      return { jira: api.asUser(), timeZone, assertCanBrowse: async () => {}, browsable: async (ids) => new Set(ids) };
    }
  } catch {
    // No user consent for this client: fall through to app access with explicit checks.
  }

  const accountId = context?.principal?.accountId ?? context?.accountId ?? payload.context?.accountId;
  if (!accountId) throw new Refusal("I couldn't confirm who is asking, so I can't read Jira for you.");

  const browsable = async (projectIds: string[]) => {
    if (projectIds.length === 0) return new Set<string>();
    const res = await api.asApp().requestJira(route`/rest/api/3/permissions/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        accountId,
        projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], projects: projectIds.map(Number) }],
      }),
    });
    if (!res.ok) throw new Refusal("I couldn't confirm your access to this project, so I won't share its data.");
    const body = (await res.json()) as { projectPermissions?: { permission: string; projects?: number[] }[] };
    return new Set((body.projectPermissions?.[0]?.projects ?? []).map(String));
  };
  const who = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`, { headers: { Accept: 'application/json' } });
  const timeZone = who.ok ? ((await who.json()) as { timeZone?: string }).timeZone : undefined;
  return {
    jira: api.asApp(),
    timeZone,
    browsable,
    assertCanBrowse: async (ids) => {
      const ok = await browsable(ids);
      if (!ids.every((id) => ok.has(id))) throw new Refusal("You don't have access to that project.");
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
async function resolveTarget(access: Access, payload: ActionPayload): Promise<{ projectKey: string; release: ReleaseInfo }> {
  const projectKey = clean(payload.projectKey)?.toUpperCase() ?? clean(payload.context?.jira?.projectKey);
  const query = clean(payload.release);

  if (projectKey) {
    const project = await getJson<{ id: string; key: string }>(access.jira, route`/rest/api/3/project/${projectKey}`);
    await access.assertCanBrowse([project.id]);
    const picked = pickRelease(await listOpenReleases(access.jira, project.key), query);
    if ('error' in picked) throw new Refusal(`${project.key}: ${picked.error}`);
    return { projectKey: project.key, release: picked };
  }

  if (!query) throw new Refusal('Which project and release? For example: project PAY, release "v2.0 Launch".');

  // No project given: look for the release name across projects the person can see.
  const page = await getJson<{ values: { id: string; key: string }[] }>(access.jira, route`/rest/api/3/project/search?maxResults=50`);
  const allowed = await access.browsable(page.values.map((p) => p.id));
  const projects = page.values.filter((p) => allowed.has(p.id));
  const matches = (
    await Promise.all(
      projects.map(async (p) => {
        const picked = pickRelease(await listOpenReleases(access.jira, p.key), query);
        return 'error' in picked ? null : { projectKey: p.key, release: picked };
      }),
    )
  ).filter((m): m is { projectKey: string; release: ReleaseInfo } => m !== null);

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
    console.error('Ship Forecast action failed', e);
    return { answer: 'Ship Forecast hit an error reading Jira. Try again in a moment.' };
  }
}

async function load(payload: ActionPayload, context: ActionContext | undefined) {
  const access = await accessFor(payload, context);
  const { projectKey, release } = await resolveTarget(access, payload);
  const data = await getForecastData(access.jira, projectKey, release.id);
  // Count days from the person's own "today", matching what the project page shows them.
  return { data: { ...data, now: localNoon(access.timeZone) }, release: data.release };
}

export const getReleaseForecast = (payload: ActionPayload, context?: ActionContext) =>
  run(async () => {
    const { data, release } = await load(payload, context);
    return forecastAnswer(forecastRelease(data), release);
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
