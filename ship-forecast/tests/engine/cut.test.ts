import { describe, expect, it } from 'vitest';
import { planScopeCut, SUNNY } from '../../src/engine/cut';
import { data, issue, release, steadyHistory } from '../fixtures';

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
