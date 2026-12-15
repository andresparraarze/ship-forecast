import { describe, expect, it } from 'vitest';
import { listSpaces, type ConfluenceRequester } from '../../src/confluence/client';

const SPACES = [
  { id: '1', key: 'ENG', name: 'Engineering', type: 'global' },
  { id: '2', key: 'SR', name: 'Shipcast Reports', type: 'collaboration' },
  { id: '3', key: 'KB', name: 'Help articles', type: 'knowledge_base' },
  { id: '4', key: '~ada', name: 'Ada Isadora', type: 'personal' },
];

/** A fake Confluence that honours the v2 spaces endpoint's `type` filter, like the real one. */
function fakeConfluence(): ConfluenceRequester {
  return {
    requestConfluence: (async (r: { value_: string }) => {
      const url = new URL(r.value_, 'https://example.test');
      const type = url.searchParams.get('type');
      const results = SPACES.filter((s) => !type || s.type === type);
      return new Response(JSON.stringify({ results }), { status: 200 });
    }) as unknown as ConfluenceRequester['requestConfluence'],
  };
}

describe('listSpaces', () => {
  it('offers team spaces of every kind, including the newer collaboration and knowledge base spaces', async () => {
    const spaces = await listSpaces(fakeConfluence());
    expect(spaces.map((s) => s.key)).toEqual(['ENG', 'SR', 'KB']);
  });

  it("leaves out personal spaces, which aren't for team reports", async () => {
    const spaces = await listSpaces(fakeConfluence());
    expect(spaces.some((s) => s.key.startsWith('~'))).toBe(false);
  });
});
