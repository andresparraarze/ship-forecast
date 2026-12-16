// Resolvers called from the Custom UI with invoke().
// They run as the signed-in user, so the forecast only uses tickets that user can see.

import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { appPageUrl, localNoon, noticeFor } from '../actions/logic';
import { ConfluenceUnavailable, createPage, listSpaces } from '../confluence/client';
import { forecastRelease } from '../engine/forecast';
import { replayAll } from '../engine/replay';
import { changeSince } from '../engine/warning';
import { addComment, asUser, CommentRefused, DaysOffForbidden, getForecastData, getProjectName, getTimelineData, getTrackRecordData, listOpenReleases, listPortfolio, releaseForIssue, setDaysOff } from '../jira/client';
import { buildReport } from '../report/confluence';

const resolver = new Resolver();

function projectKeyFrom(context: { extension?: { project?: { key?: string } } }): string {
  const key = context.extension?.project?.key;
  if (!key) throw new Error('Shipcast must be opened from a Jira project.');
  return key;
}

/** The page's project, or on the portfolio page (no project) the one the call names. */
function projectKeyOr(context: { extension?: { project?: { key?: string } } }, payload: unknown): string {
  if (context.extension?.project?.key) return context.extension.project.key;
  const key = String((payload as { projectKey?: string } | undefined)?.projectKey ?? '');
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error('A project key is required.');
  return key;
}

/** Releases across projects for the portfolio map; the browser forecasts each one. */
resolver.define('getPortfolio', async ({ context }) => {
  const jira = asUser();
  const me = await jira.requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } });
  const timeZone = me.ok ? ((await me.json()) as { timeZone?: string }).timeZone : (context as { timezone?: string }).timezone;
  return { releases: await listPortfolio(jira, localNoon(timeZone).slice(0, 10)) };
});

/** Open releases of a named project, for the gadget and macro settings. */
resolver.define('getReleasesFor', async ({ payload }) => {
  const projectKey = String((payload as { projectKey?: string } | undefined)?.projectKey ?? '');
  if (!/^[A-Z][A-Z0-9_]*$/.test(projectKey)) throw new Error('A project key is required.');
  return { projectKey, releases: await listOpenReleases(asUser(), projectKey) };
});

/** Open releases for the project the page is opened in. */
resolver.define('getReleases', async ({ context }) => {
  const projectKey = projectKeyFrom(context);
  return { projectKey, releases: await listOpenReleases(asUser(), projectKey) };
});

/** Raw inputs for one release; the browser runs the forecast so what-ifs are instant. */
resolver.define('getForecastData', async ({ payload, context }) => {
  const projectKey = projectKeyOr(context, payload);
  const versionId = String((payload as { versionId?: string }).versionId ?? '');
  if (!/^\d+$/.test(versionId)) throw new Error('A release id is required.');
  return getForecastData(asUser(), projectKey, versionId);
});

/** For "How we got here": finished tickets and longer pace history, fetched only when someone presses play. */
resolver.define('getTimeline', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context);
  const versionId = String((payload as { versionId?: string }).versionId ?? '');
  if (!/^\d+$/.test(versionId)) throw new Error('A release id is required.');
  return getTimelineData(asUser(), projectKey, versionId);
});

/** Saves the project's days off (holidays) for every forecast of it; needs the right to administer the project. */
resolver.define('setDaysOff', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context);
  const days = (payload as { days?: unknown }).days;
  try {
    return { ok: true, days: await setDaysOff(asUser(), projectKey, Array.isArray(days) ? days : []) };
  } catch (e) {
    if (e instanceof DaysOffForbidden) return { ok: false, message: e.message };
    throw e;
  }
});

/** Recent finished releases and history, so the browser can replay them (Track record). */
resolver.define('getTrackRecord', async ({ context }) => getTrackRecordData(asUser(), projectKeyFrom(context)));

/** For the ticket panel: the ticket's key and the forecast inputs of its release (null if none). */
resolver.define('getIssueImpact', async ({ context }) => {
  const issueKey = (context as { extension?: { issue?: { key?: string } } }).extension?.issue?.key;
  if (!issueKey) throw new Error('Open Shipcast from a Jira ticket.');
  const target = await releaseForIssue(asUser(), issueKey);
  if (!target) return { issueKey, data: null, viaBlocked: false };
  return { issueKey, viaBlocked: target.viaBlocked, data: await getForecastData(asUser(), target.projectKey, target.versionId) };
});

/** Confluence spaces the person can pick for the weekly report; unavailable if the app isn't in Confluence. */
resolver.define('getReportSpaces', async () => {
  try {
    return { available: true, spaces: await listSpaces(api.asUser()) };
  } catch (e) {
    if (e instanceof ConfluenceUnavailable) return { available: false, spaces: [] };
    throw e;
  }
});

/** Writes this week's forecast for a release as a new Confluence page, as the signed-in person. */
resolver.define('createReport', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context);
  const { versionId, spaceId } = payload as { versionId?: string; spaceId?: string };
  if (!/^\d+$/.test(String(versionId ?? '')) || !/^\d+$/.test(String(spaceId ?? ''))) {
    throw new Error('A release and a Confluence space are required.');
  }
  const jira = asUser();
  const me = await jira.requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } });
  const timeZone = me.ok ? ((await me.json()) as { timeZone?: string }).timeZone : undefined;
  const now = localNoon(timeZone);

  const [raw, history] = await Promise.all([getForecastData(jira, projectKey, String(versionId)), getTrackRecordData(jira, projectKey)]);
  const data = { ...raw, now };
  const forecast = forecastRelease(data);
  const report = buildReport({
    projectKey,
    release: data.release,
    forecast,
    change: changeSince(data, forecast),
    replays: replayAll(history),
    madeOn: now.slice(0, 10),
  });
  const siteUrl = (context as { siteUrl?: string }).siteUrl;
  return createPage(api.asUser(), String(spaceId), report.title, report.body, siteUrl);
});

interface NoticeContext {
  extension?: { project?: { key?: string } };
  siteUrl?: string;
  localId?: string;
  timezone?: string;
}

/** The comment for one of the release's storm fronts, built from today's data on the server. */
async function buildNotice(payload: unknown, context: NoticeContext) {
  const projectKey = projectKeyFrom(context);
  const { versionId, blockerKey } = (payload ?? {}) as { versionId?: string; blockerKey?: string };
  if (!/^\d+$/.test(String(versionId ?? '')) || !/^[A-Z][A-Z0-9_]*-\d+$/i.test(String(blockerKey ?? ''))) {
    throw new Error('A release and a ticket key are required.');
  }
  const jira = asUser();
  const me = await jira.requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } });
  const timeZone = me.ok ? ((await me.json()) as { timeZone?: string }).timeZone : undefined;
  const [raw, projectName] = await Promise.all([getForecastData(jira, projectKey, String(versionId)), getProjectName(jira, projectKey)]);
  const pageUrl = appPageUrl(context.siteUrl, context.localId, projectKey);
  return { notice: noticeFor({ ...raw, now: localNoon(timeZone) }, String(blockerKey), { projectName, pageUrl }), jira, siteUrl: context.siteUrl };
}

/** What "Tell {team}" would post, shown before anything is posted. */
resolver.define('previewNotice', async ({ payload, context }) => {
  const { notice } = await buildNotice(payload, context);
  return typeof notice === 'string' ? { ok: false, message: notice } : { ok: true, key: notice.ticket, text: notice.text };
});

/** Posts the notice as a comment on the other team's ticket, as the signed-in person, after they confirmed it. */
resolver.define('notifyBlocker', async ({ payload, context }) => {
  const { notice, jira, siteUrl } = await buildNotice(payload, context);
  if (typeof notice === 'string') return { ok: false, message: notice };
  try {
    const { id } = await addComment(jira, notice.ticket, notice.text);
    const url = siteUrl ? `${siteUrl.replace(/\/$/, '')}/browse/${notice.ticket}?focusedCommentId=${id}` : null;
    return { ok: true, key: notice.ticket, url };
  } catch (e) {
    if (e instanceof CommentRefused) {
      return { ok: false, message: `Jira didn't let you comment on ${notice.ticket}. You may not have permission to comment in that project.` };
    }
    throw e;
  }
});

export const handler = resolver.getDefinitions();
