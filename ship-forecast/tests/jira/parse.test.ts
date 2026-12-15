import { describe, expect, it } from 'vitest';
import { addedToReleaseAt, blockersOf, countReopens, toSnapshot, type IssueLink } from '../../src/jira/parse';

const status = (key: string) => ({ name: key, statusCategory: { key } });
const blocks = { inward: 'is blocked by', outward: 'blocks' };

describe('blockersOf', () => {
  it('returns inward "is blocked by" links with their done state', () => {
    const links: IssueLink[] = [
      { type: blocks, inwardIssue: { key: 'A-2', fields: { status: status('indeterminate') } } },
      { type: blocks, inwardIssue: { key: 'A-3', fields: { status: status('done') } } },
      // This ticket blocks A-4: not a blocker of this ticket.
      { type: blocks, outwardIssue: { key: 'A-4', fields: { status: status('new') } } },
      { type: { inward: 'relates to', outward: 'relates to' }, inwardIssue: { key: 'A-5', fields: { status: status('new') } } },
    ];
    expect(blockersOf(links)).toEqual([
      { key: 'A-2', done: false },
      { key: 'A-3', done: true },
    ]);
  });

  it('handles missing links', () => {
    expect(blockersOf(undefined)).toEqual([]);
  });
});

describe('countReopens', () => {
  const categories = new Map([
    ['1', 'new'],
    ['3', 'indeterminate'],
    ['10', 'done'],
  ] as const);

  it('counts done -> not-done status moves only', () => {
    const changelog = {
      histories: [
        { created: '2026-12-01T00:00:00Z', items: [{ field: 'status', from: '3', to: '10' }] },
        { created: '2026-12-02T00:00:00Z', items: [{ field: 'status', from: '10', to: '3' }] },
        { created: '2026-12-03T00:00:00Z', items: [{ field: 'status', from: '1', to: '3' }] },
        { created: '2026-12-04T00:00:00Z', items: [{ field: 'status', from: '10', to: '1' }, { field: 'assignee', from: null, to: 'x' }] },
      ],
    };
    expect(countReopens(changelog, new Map(categories))).toBe(2);
  });
});

describe('addedToReleaseAt', () => {
  it('returns the latest time the version was added', () => {
    const changelog = {
      histories: [
        { created: '2026-12-02T00:00:00Z', items: [{ field: 'Fix Version', from: null, to: '10001' }] },
        { created: '2026-12-03T00:00:00Z', items: [{ field: 'Fix Version', from: '10001', to: null }] },
        { created: '2026-12-05T00:00:00Z', items: [{ field: 'Fix Version', from: null, to: '10001' }] },
        { created: '2026-12-06T00:00:00Z', items: [{ field: 'Fix Version', from: null, to: '99999' }] },
      ],
    };
    expect(addedToReleaseAt(changelog, '10001')).toBe('2026-12-05T00:00:00Z');
    expect(addedToReleaseAt(undefined, '10001')).toBeNull();
  });
});

describe('toSnapshot', () => {
  it('flattens a search result', () => {
    const snap = toSnapshot(
      {
        key: 'A-1',
        fields: {
          summary: 'Checkout flow',
          status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
          assignee: null,
          created: 'c',
          updated: 'u',
          resolutiondate: null,
        },
      },
      '10001',
      new Map(),
    );
    expect(snap).toMatchObject({ key: 'A-1', statusName: 'In Review', statusCategory: 'indeterminate', assigneeName: null, blockedBy: [] });
  });
});
