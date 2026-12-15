import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { describeImpact } from '../../src/engine/narrate';
import { data, issue, release, steadyHistory } from '../fixtures';

const friday = release({ name: 'v2.0 Launch', releaseDate: '2026-12-18' });
const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`A-${i + 1}`));

describe('describeImpact', () => {
  const d = data({ issues: [...open(10), issue('PAY-7', { blockedBy: [{ key: 'X-1', done: false }] })], historyResolved: steadyHistory(2), release: friday });

  it('says how much the release depends on an open ticket', () => {
    const before = forecastRelease(d);
    const after = forecastRelease(d, { excludeKeys: ['PAY-7'] });
    expect(describeImpact('PAY-7', d.issues, before, after, friday.name, [])).toBe(
      'PAY-7 is one of 11 open tickets in v2.0 Launch, which has a 0% chance of shipping by Fri, Dec 18. Without it, the chance would be 100%.',
    );
  });

  it('names the open tickets in the release that wait on it', () => {
    const before = forecastRelease(d);
    const after = forecastRelease(d, { excludeKeys: ['X-1'] });
    expect(describeImpact('X-1', d.issues, before, after, friday.name, ['PAY-7'])).toContain('PAY-7 is waiting on it.');
  });

  it('is short for a finished ticket', () => {
    const done = data({ issues: [...open(3), issue('D-1', { statusCategory: 'done' })], historyResolved: steadyHistory(2), release: friday });
    const f = forecastRelease(done);
    expect(describeImpact('D-1', done.issues, f, null, friday.name, [])).toBe(
      'D-1 is done. v2.0 Launch has a 100% chance of shipping by Fri, Dec 18.',
    );
  });

  it('talks about dates when the release has no due date', () => {
    const undated = data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ name: 'Later', releaseDate: null }) });
    const before = forecastRelease(undated);
    const after = forecastRelease(undated, { excludeKeys: ['A-1', 'A-2'] });
    expect(describeImpact('A-1', undated.issues, before, after, 'Later', [])).toMatch(
      /^A-1 is one of 10 open tickets in Later, most likely done .+\. Without it, most likely done .+\.$/,
    );
  });
});
