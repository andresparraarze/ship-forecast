import { describe, expect, it } from 'vitest';
import { planScopeCut, SUNNY } from '../../src/engine/cut';
import { data, issue, otherTeam, release, steadyHistory } from '../fixtures';

// Two tickets a day, every day: Mon Dec 14 to Fri Dec 18 finishes exactly 10.
const friday = release({ releaseDate: '2026-12-18' });
const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`A-${i + 1}`));

describe('planScopeCut', () => {
  it('cuts the fewest tickets that make the forecast sunny, riskiest first', () => {
    const issues = [
      ...open(10),
      issue('R-1', { assigneeName: null }), // unassigned: score 1
      issue('R-2', { blockedBy: [{ key: 'X-1', done: false }] }), // blocked: score 3
    ];
    const plan = planScopeCut(data({ issues, historyResolved: steadyHistory(2), release: friday }));
    expect(plan.status).toBe('found');
    expect(plan.keys).toEqual(['R-2', 'R-1']);
    expect(plan.before.chanceByDue).toBe(0);
    expect(plan.after!.chanceByDue).toBeGreaterThanOrEqual(SUNNY);
  });

  it('prefers work nobody has started when no ticket is risky', () => {
    const issues = [...open(10), issue('N-1', { statusCategory: 'new', statusName: 'To Do' })];
    const plan = planScopeCut(data({ issues, historyResolved: steadyHistory(2), release: friday }));
    expect(plan.keys).toEqual(['N-1']);
  });

  it('cuts nothing when the release is already sunny', () => {
    const plan = planScopeCut(data({ issues: open(4), historyResolved: steadyHistory(2), release: friday }));
    expect(plan.status).toBe('already-sunny');
    expect(plan.keys).toEqual([]);
  });

  it('gives up after the most it may cut, and says so', () => {
    const plan = planScopeCut(data({ issues: open(30), historyResolved: steadyHistory(2), release: friday }), { maxCut: 5 });
    expect(plan.status).toBe('not-enough');
    expect(plan.keys).toHaveLength(5);
  });

  it('needs a due date', () => {
    const plan = planScopeCut(data({ issues: open(12), historyResolved: steadyHistory(2), release: release({ releaseDate: null }) }));
    expect(plan.status).toBe('no-due-date');
    expect(plan.keys).toEqual([]);
  });

  it('never cuts tickets that are already done or already left out', () => {
    const issues = [...open(11), issue('D-1', { statusCategory: 'done' }), issue('R-1', { assigneeName: null })];
    const plan = planScopeCut(data({ issues, historyResolved: steadyHistory(2), release: friday }), { excludeKeys: ['R-1'] });
    expect(plan.keys).not.toContain('D-1');
    expect(plan.keys).not.toContain('R-1');
    expect(plan.keys).toHaveLength(1);
  });
});

describe('planScopeCut with work waiting on another team', () => {
  it('leaves out the ticket waiting on the other team first: one ticket clears the front', () => {
    // Our team: 2 a day, 4 open, due Tue 12-15 (2 working days): enough on our own.
    // A-1 waits on Platform's P-7, which is 10th in their line at 1 a day.
    const d = data({
      issues: [
        issue('A-1', { blockedBy: [{ key: 'P-7', done: false }] }),
        issue('A-2', { reopenCount: 2, assigneeName: null }),
        issue('A-3'),
        issue('A-4'),
      ],
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2026-12-15' }),
      otherTeams: [otherTeam({ blockers: [{ key: 'P-7', summary: 'Raise API limits', statusCategory: 'new', ahead: 9 }] })],
    });
    const plan = planScopeCut(d);
    expect(plan.status).toBe('found');
    expect(plan.keys).toEqual(['A-1']);
  });
});
