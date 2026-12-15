import { describe, expect, it } from 'vitest';
import { moveAnswer, pickNextRelease, splitMovable, suggestAnswer } from '../../src/actions/logic';
import { planScopeCut } from '../../src/engine/cut';
import { forecastRelease } from '../../src/engine/forecast';
import { data, issue, release, steadyHistory } from '../fixtures';

const v20 = release({ id: '1', name: 'v2.0 Launch', releaseDate: '2026-12-18' });
const v21 = release({ id: '2', name: 'v2.1', releaseDate: '2027-01-22' });
const undated = release({ id: '3', name: 'Someday', releaseDate: null });

describe('pickNextRelease', () => {
  it('is the next open release by due date', () => {
    expect(pickNextRelease([v20, v21, undated], '1')?.name).toBe('v2.1');
  });
  it('is an undated release when nothing dated comes after', () => {
    expect(pickNextRelease([v20, v21, undated], '2')?.name).toBe('Someday');
  });
  it('is null when there is nowhere to move to', () => {
    expect(pickNextRelease([v20], '1')).toBeNull();
  });
});

describe('splitMovable', () => {
  const issues = [issue('PAY-1'), issue('PAY-2', { statusCategory: 'done' })];
  it('moves open tickets of the release and explains the rest', () => {
    expect(splitMovable(issues, ['PAY-1', 'PAY-2', 'PAY-9'])).toEqual({
      movable: ['PAY-1'],
      skipped: ['PAY-2 is already done', 'PAY-9 is not in this release'],
    });
  });
});

describe('suggestAnswer', () => {
  const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`A-${i + 1}`));
  it('proposes the cut and where the tickets would go, and asks first', () => {
    const issues = [...open(10), issue('R-1', { assigneeName: null }), issue('R-2', { blockedBy: [{ key: 'X-1', done: false }] })];
    const d = data({ issues, historyResolved: steadyHistory(2), release: v20 });
    const a = suggestAnswer(planScopeCut(d), v20, v21);
    expect(a.answer).toBe(
      "v2.0 Launch has a 0% chance of shipping by Fri, Dec 18. Moving R-2 Ticket R-2 (Blocked by X-1, which isn't done) and " +
        'R-1 Ticket R-1 (Nobody is assigned) to v2.1 raises it to 100% (sunny). Nothing has changed yet: ' +
        'ask the person before moving them with move_tickets_to_release.',
    );
    expect(a).toMatchObject({ suggestedKeys: ['R-2', 'R-1'], moveTo: 'v2.1', chanceBefore: 0, chanceAfter: 100 });
  });
  it('says when the release is already sunny', () => {
    const d = data({ issues: open(3), historyResolved: steadyHistory(2), release: v20 });
    expect(suggestAnswer(planScopeCut(d), v20, v21).answer).toBe(
      'v2.0 Launch is already sunny: a 100% chance of shipping by Fri, Dec 18. No need to cut anything.',
    );
  });
  it('says when no release comes after this one', () => {
    const issues = [...open(10), issue('R-1', { assigneeName: null })];
    const d = data({ issues, historyResolved: steadyHistory(2), release: v20 });
    expect(suggestAnswer(planScopeCut(d), v20, null).answer).toContain('There is no later release to move them to; create one first.');
  });
});

describe('moveAnswer', () => {
  it('reports what moved, what did not, and the new forecast', () => {
    const d = data({ issues: [issue('A-1')], historyResolved: steadyHistory(2), release: v20 });
    const f = forecastRelease(d);
    expect(moveAnswer(['PAY-154', 'PAY-155'], ['PAY-9 is not in this release'], v20, v21, f)).toBe(
      'Moved PAY-154 and PAY-155 from v2.0 Launch to v2.1. PAY-9 is not in this release. ' +
        "There's now a 100% chance v2.0 Launch ships by Fri, Dec 18.",
    );
  });
});
