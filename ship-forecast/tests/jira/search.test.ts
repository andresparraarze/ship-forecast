import { describe, expect, it } from 'vitest';
import { getResolvedHistory, searchAll, type JiraRequester } from '../../src/jira/client';

/** A fake Jira holding `total` tickets: ids are 1..total. Records every search body. */
function fakeJira(total: number) {
  const calls: Record<string, unknown>[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const jira = {
    requestJira: async (_route: unknown, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
      calls.push(body);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      const fields = body.fields as string[];
      const all = Array.from({ length: total }, (_, i) => String(i + 1));
      let issues: { id: string; key: string; fields: Record<string, unknown> }[];
      let nextPageToken: string | undefined;
      if (fields.length === 1 && fields[0] === 'id') {
        const start = Number(body.nextPageToken ?? 0);
        const page = all.slice(start, start + Number(body.maxResults));
        nextPageToken = start + page.length < total ? String(start + page.length) : undefined;
        issues = page.map((id) => ({ id, key: `PAY-${id}`, fields: {} }));
      } else {
        const ids = /id in \(([^)]*)\)/.exec(String(body.jql))![1].split(',');
        // Jira returns a batch in its own order; the caller must restore the search order.
        issues = ids.reverse().map((id) => ({ id, key: `PAY-${id}`, fields: { summary: `Ticket ${id}` } }));
      }
      return new Response(JSON.stringify({ issues, nextPageToken, isLast: !nextPageToken }), { status: 200 });
    },
  } as unknown as JiraRequester;
  return { jira, calls, maxInFlight: () => maxInFlight };
}

describe('searchAll', () => {
  it('finds ids in big pages, then loads details in batches of 100, in search order', async () => {
    const f = fakeJira(250);
    const issues = await searchAll<{ summary: string }>(f.jira, 'project = PAY ORDER BY key', ['summary']);
    expect(issues.map((i) => i.key)).toEqual(Array.from({ length: 250 }, (_, i) => `PAY-${i + 1}`));
    expect(issues[0].fields.summary).toBe('Ticket 1');
    const idCalls = f.calls.filter((c) => (c.fields as string[])[0] === 'id');
    expect(idCalls).toHaveLength(1);
    expect(f.calls).toHaveLength(1 + 3);
  });

  it('passes expand through to the detail requests only', async () => {
    const f = fakeJira(5);
    await searchAll(f.jira, 'project = PAY', ['summary'], 'changelog');
    expect(f.calls[0].expand).toBeUndefined();
    expect(f.calls[1].expand).toBe('changelog');
  });

  it('runs detail batches in parallel, but at most 6 at a time', async () => {
    const f = fakeJira(2000);
    await searchAll(f.jira, 'project = PAY', ['summary']);
    expect(f.maxInFlight()).toBeGreaterThan(1);
    expect(f.maxInFlight()).toBeLessThanOrEqual(6);
  });

  it('makes no detail requests when nothing matches', async () => {
    const f = fakeJira(0);
    expect(await searchAll(f.jira, 'project = PAY', ['summary'])).toEqual([]);
    expect(f.calls).toHaveLength(1);
  });
});

describe('getResolvedHistory', () => {
  it("asks for a week more than the window, so its first day and the weekend before it are whole", async () => {
    const f = fakeJira(1);
    await getResolvedHistory(f.jira, 'PAY', 84);
    expect(f.calls[0].jql).toContain('resolved >= -91d');
  });
});
