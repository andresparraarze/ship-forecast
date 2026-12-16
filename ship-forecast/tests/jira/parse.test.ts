import { describe, expect, it } from 'vitest';
import { addedToReleaseAt, blockersOf, countReopens, linkTimes, outsideBlockers, parseDaysOff, reopenTimes, toSnapshot, type IssueLink } from '../../src/jira/parse';
import { issue } from '../fixtures';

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

describe('reopenTimes', () => {
  it('reopenTimes returns each done→open transition time', () => {
    const categories = new Map<string, 'new' | 'indeterminate' | 'done'>([['1', 'new'], ['3', 'indeterminate'], ['10', 'done']]);
    const changelog = {
      histories: [
        { created: '2026-12-01T00:00:00Z', items: [{ field: 'status', from: '3', to: '10' }] },
        { created: '2026-12-02T00:00:00Z', items: [{ field: 'status', from: '10', to: '3' }] },
        { created: '2026-12-04T00:00:00Z', items: [{ field: 'status', from: '10', to: '1' }] },
      ],
    };
    expect(reopenTimes(changelog, categories)).toEqual(['2026-12-02T00:00:00Z', '2026-12-04T00:00:00Z']);
    expect(reopenTimes(undefined, categories)).toEqual([]);
  });
});

describe('linkTimes', () => {
  it('linkTimes finds when a blocker was linked', () => {
    const changelog = {
      histories: [
        { created: '2026-12-15T00:51:37.524-0500', items: [{ field: 'Link', from: null, to: 'PAY-158', toString: 'This work item is blocked by PAY-158' }] },
        { created: '2026-12-15T21:31:35.715-0500', items: [{ field: 'Link', from: null, to: 'PLTF-71', toString: 'This work item blocks PLTF-71' }] },
        { created: '2026-12-15T21:32:31.910-0500', items: [{ field: 'Link', from: null, to: 'PLTF-71', toString: 'This work item is blocked by PLTF-71' }] },
      ],
    };
    expect(linkTimes(changelog)).toEqual(new Map([['PAY-158', '2026-12-15T00:51:37.524-0500'], ['PLTF-71', '2026-12-15T21:32:31.910-0500']]));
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

describe('parseDaysOff', () => {
  it('keeps valid days, once each, in order', () => {
    expect(parseDaysOff({ days: ['2026-12-25', '2026-12-24', '2026-12-25', 'soon', 7] })).toEqual(['2026-12-24', '2026-12-25']);
  });
  it('is empty for anything else', () => {
    expect(parseDaysOff(null)).toEqual([]);
    expect(parseDaysOff({ days: 'x' })).toEqual([]);
  });
});

describe('outsideBlockers', () => {
  it("groups the open blockers from other projects by project, for unfinished tickets only", () => {
    const issues = [
      issue('PAY-1', { blockedBy: [{ key: 'PLAT-4', done: false }, { key: 'PAY-9', done: false }, { key: 'DATA-2', done: false }] }),
      issue('PAY-2', { blockedBy: [{ key: 'PLAT-4', done: false }, { key: 'PLAT-5', done: true }] }),
      issue('PAY-3', { statusCategory: 'done', blockedBy: [{ key: 'PLAT-6', done: false }] }),
    ];
    expect(outsideBlockers(issues, 'PAY')).toEqual(
      new Map([
        ['PLAT', ['PLAT-4']],
        ['DATA', ['DATA-2']],
      ]),
    );
  });
});
