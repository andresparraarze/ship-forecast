import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { stormModel } from '../../src/engine/storm';
import { data, issue, release, steadyHistory } from '../fixtures';

const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`A-${i + 1}`));

function model(issues = open(10), due = '2026-12-25', excludeKeys: string[] = []) {
  const d = data({ issues, historyResolved: steadyHistory(2), release: release({ releaseDate: due }) });
  const f = forecastRelease(d, { excludeKeys });
  return stormModel(d.issues, f);
}

describe('stormModel', () => {
  it('has one particle per open ticket still in the release, and none for done or left-out tickets', () => {
    const issues = [...open(5), issue('D-1', { statusCategory: 'done' })];
    const m = model(issues, '2026-12-25', ['A-2']);
    expect(m.particles.map((p) => p.key).sort()).toEqual(['A-1', 'A-3', 'A-4', 'A-5']);
  });

  it('places each ticket the same way every time', () => {
    expect(model().particles).toEqual(model().particles);
  });

  it('marks blocked tickets for lightning and other risky ones as risky', () => {
    const issues = [
      issue('B-1', { blockedBy: [{ key: 'X-1', done: false }] }),
      issue('R-1', { assigneeName: null }),
      issue('C-1'),
    ];
    const kinds = Object.fromEntries(model(issues).particles.map((p) => [p.key, p.kind]));
    expect(kinds).toEqual({ 'B-1': 'blocked', 'R-1': 'risky', 'C-1': 'calm' });
  });

  it('pulls the riskiest tickets toward the eye of the storm', () => {
    const issues = [issue('B-1', { blockedBy: [{ key: 'X-1', done: false }], assigneeName: null }), ...open(30)];
    const ps = model(issues).particles;
    const blocked = ps.find((p) => p.key === 'B-1')!;
    const calm = ps.filter((p) => p.kind === 'calm');
    const meanCalm = calm.reduce((s, p) => s + p.radius, 0) / calm.length;
    expect(blocked.radius).toBeLessThan(meanCalm);
  });

  it('is wilder the lower the chance: faster spin, more darkness and lightning', () => {
    const calm = model(open(10), '2026-12-25'); // certain
    const storm = model(open(10), '2026-12-15'); // hopeless
    expect(storm.intensity).toBeGreaterThan(calm.intensity);
    expect(storm.spin).toBeGreaterThan(calm.spin);
    expect(storm.darkness).toBeGreaterThan(calm.darkness);
    expect(calm.intensity).toBe(0);
    expect(storm.intensity).toBe(1);
  });

  it('keeps radius and height inside the unit storm', () => {
    for (const p of model(open(200)).particles) {
      expect(p.radius).toBeGreaterThan(0);
      expect(p.radius).toBeLessThanOrEqual(1);
      expect(Math.abs(p.height)).toBeLessThanOrEqual(1);
    }
  });
});
