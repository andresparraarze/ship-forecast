// Resolvers called from the Custom UI with invoke().
// They run as the signed-in user, so the forecast only uses tickets that user can see.

import Resolver from '@forge/resolver';
import { asUser, getForecastData, getTrackRecordData, listOpenReleases } from '../jira/client';

const resolver = new Resolver();

function projectKeyFrom(context: { extension?: { project?: { key?: string } } }): string {
  const key = context.extension?.project?.key;
  if (!key) throw new Error('Ship Forecast must be opened from a Jira project.');
  return key;
}

/** Open releases for the project the page is opened in. */
resolver.define('getReleases', async ({ context }) => {
  const projectKey = projectKeyFrom(context);
  return { projectKey, releases: await listOpenReleases(asUser(), projectKey) };
});

/** Raw inputs for one release; the browser runs the forecast so what-ifs are instant. */
resolver.define('getForecastData', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context);
  const versionId = String((payload as { versionId?: string }).versionId ?? '');
  if (!/^\d+$/.test(versionId)) throw new Error('A release id is required.');
  return getForecastData(asUser(), projectKey, versionId);
});

/** Recent finished releases and history, so the browser can replay them (Track record). */
resolver.define('getTrackRecord', async ({ context }) => getTrackRecordData(asUser(), projectKeyFrom(context)));

export const handler = resolver.getDefinitions();
