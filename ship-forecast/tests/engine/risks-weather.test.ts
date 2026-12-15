import { describe, expect, it } from 'vitest';
import { assessRisks } from '../../src/engine/risks';
import { weatherFor } from '../../src/engine/weather';
import { NOW, issue, release } from '../fixtures';

const codes = (r: ReturnType<typeof assessRisks>[number]) => r.signals.map((s) => s.code);

describe('assessRisks', () => {
  it('flags tickets blocked by unfinished work, naming the blocker', () => {
    const [r] = assessRisks([issue('A-1', { blockedBy: [{ key: 'A-9', done: false }, { key: 'A-8', done: true }] })], release(), NOW);
    expect(codes(r)).toEqual(['blocked']);
    expect(r.signals[0].text).toContain('A-9');
    expect(r.signals[0].text).not.toContain('A-8');
  });

  it('flags tickets with no update for 5+ days', () => {
    const [r] = assessRisks([issue('A-1', { updated: '2026-12-07T09:00:00.000Z' })], release(), NOW);
    expect(codes(r)).toEqual(['stale']);
    expect(r.signals[0].text).toMatch(/7 days/);
  });

  it('flags reopened, unassigned and late-added tickets', () => {
    const [r] = assessRisks(
      [issue('A-1', { reopenCount: 2, assigneeName: null, addedToReleaseAt: '2026-12-10T09:00:00.000Z' })],
      release({ startDate: '2026-12-01' }),
      NOW,
    );
    expect(codes(r).sort()).toEqual(['added-late', 'reopened', 'unassigned']);
  });

  it('does not flag a late addition when the release has no start date', () => {
    expect(assessRisks([issue('A-1', { addedToReleaseAt: '2026-12-10T09:00:00.000Z' })], release({ startDate: null }), NOW)).toEqual([]);
  });

  it('ignores finished tickets and tickets with no signals', () => {
    const risks = assessRisks(
      [issue('A-1', { statusCategory: 'done', assigneeName: null }), issue('A-2')],
      release(),
      NOW,
    );
    expect(risks).toEqual([]);
  });

  it('ranks the riskiest ticket first', () => {
    const risks = assessRisks(
      [
        issue('A-1', { assigneeName: null }),
        issue('A-2', { blockedBy: [{ key: 'A-9', done: false }], updated: '2026-12-01T09:00:00.000Z' }),
      ],
      release(),
      NOW,
    );
    expect(risks.map((r) => r.key)).toEqual(['A-2', 'A-1']);
    expect(risks[0].score).toBeGreaterThan(risks[1].score);
  });
});

describe('weatherFor', () => {
  it('maps chance to weather', () => {
    expect(weatherFor(0.83)).toBe('sunny');
    expect(weatherFor(0.75)).toBe('sunny');
    expect(weatherFor(0.6)).toBe('cloudy');
    expect(weatherFor(0.5)).toBe('cloudy');
    expect(weatherFor(0.41)).toBe('storm');
  });
});
