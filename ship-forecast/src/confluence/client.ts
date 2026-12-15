// Confluence REST (v2) calls for the weekly report, made as the signed-in person,
// so pages land only in spaces they can write to, under their name.
import api, { route } from '@forge/api';

export type ConfluenceRequester = Pick<ReturnType<typeof api.asUser>, 'requestConfluence'>;

export interface Space {
  id: string;
  key: string;
  name: string;
}

/** Thrown when Shipcast can't reach Confluence on this site (usually: not added to Confluence yet). */
export class ConfluenceUnavailable extends Error {}

/** How many title variants to try when a page with the same title already exists in the space. */
const TITLE_TRIES = 5;

/**
 * Team spaces the person can see. No `type` filter: newer sites make "collaboration" and "knowledge_base"
 * spaces, not "global" ones. Personal spaces are left out, since a team report doesn't belong there.
 */
export async function listSpaces(confluence: ConfluenceRequester): Promise<Space[]> {
  const res = await confluence.requestConfluence(route`/wiki/api/v2/spaces?limit=250&status=current&sort=name`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new ConfluenceUnavailable(`Confluence request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }
  const body = (await res.json()) as { results: { id: string; key: string; name: string; type?: string }[] };
  return body.results.filter((s) => s.type !== 'personal').map((s) => ({ id: String(s.id), key: s.key, name: s.name }));
}

/** Creates a page at the top of the space; if the title is taken, adds " (2)", " (3)"… Returns its web link. */
export async function createPage(
  confluence: ConfluenceRequester,
  spaceId: string,
  title: string,
  storage: string,
  siteUrl: string | undefined,
): Promise<{ id: string; title: string; url: string }> {
  let lastError = '';
  for (let n = 1; n <= TITLE_TRIES; n++) {
    const tryTitle = n === 1 ? title : `${title} (${n})`;
    const res = await confluence.requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ spaceId, status: 'current', title: tryTitle, body: { representation: 'storage', value: storage } }),
    });
    if (res.ok) {
      const page = (await res.json()) as { id: string; title: string; _links?: { base?: string; webui?: string } };
      const webui = page._links?.webui ?? `/pages/${page.id}`;
      const base = page._links?.base ?? (siteUrl ? `${siteUrl}/wiki` : '');
      return { id: String(page.id), title: page.title, url: `${base}${webui}` };
    }
    lastError = `(${res.status}): ${(await res.text()).slice(0, 300)}`;
    // A title clash comes back as 400 mentioning the title; anything else won't be fixed by renaming.
    if (res.status !== 400 || !/title/i.test(lastError)) break;
  }
  throw new Error(`Couldn't create the Confluence page ${lastError}`);
}
