import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { afterImport, buildDemo, KNOBS, type DemoFile } from '../../seed/demo';
import { planScopeCut } from '../../src/engine/cut';
import { forecastRelease } from '../../src/engine/forecast';
import { replayAll } from '../../src/engine/replay';
import { timelapse } from '../../src/engine/timelapse';
import { changeSince } from '../../src/engine/warning';

const file: DemoFile = JSON.parse(readFileSync(new URL('../../../demo/shipcast-demo.json', import.meta.url), 'utf8'));

describe('the importable demo teams', () => {
  it('is the file the generator writes', () => {
    expect(file).toEqual(buildDemo(KNOBS));
  });

  it('has only dates relative to the import, unique ids and valid links', () => {
    expect(JSON.stringify(file)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    const ids = file.projects.flatMap((p) => p.issues.map((i) => i.externalId));
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of file.links) expect(ids).toEqual(expect.arrayContaining([l.sourceId, l.destinationId]));
  });

  // One full week: a judge may import it on any day.
  for (let d = 5; d <= 11; d++) {
    const at = `2027-01-${String(d).padStart(2, '0')}T17:00:00.000Z`;
    it(`is still a storm when imported on the evening of ${at.slice(0, 10)} in the US`, () => {
      // Jira's release dates are then a day ahead of the page's day, which leaves a day more.
      const { data } = afterImport(file, new Date(Date.parse(at) + 8 * 3_600_000).toISOString(), at);
      expect(forecastRelease(data).chanceByDue).toBeLessThan(0.45);
      expect(planScopeCut(data).status).toBe('found');
    });
    it(`tells the story when imported on ${at.slice(0, 10)}`, () => {
      const { data, trackRecord } = afterImport(file, at, at);
      const f = forecastRelease(data);
      expect(f.lowConfidence).toBe(false);
      expect(f.weather).toBe('storm');
      expect(f.chanceWithoutFronts! - f.chanceByDue!).toBeGreaterThanOrEqual(0.1);
      expect(f.risks[0].signals[0].code).toBe('blocked');
      expect(f.risks[1].signals[0].code).toBe('reopened');
      // The page loads the pace window plus a week, the replay far more: both must say the same.
      const loaded = (days: number) => trackRecord.projectResolved.filter((r) => Date.parse(r) >= Date.parse(at) - days * 86_400_000);
      expect(forecastRelease({ ...data, historyResolved: loaded(91) }).chanceByDue).toBe(forecastRelease({ ...data, historyResolved: loaded(140) }).chanceByDue);
      const change = changeSince(data, f)!;
      expect(change.warning).toBe(true);
      expect(change.added).toEqual([]);
      expect(change.waits).toHaveLength(1);
      const cut = planScopeCut(data);
      expect(cut.status).toBe('found');
      expect(cut.keys.length).toBeLessThanOrEqual(3);
      expect(timelapse(data).length).toBeGreaterThan(10);
      const replays = replayAll(trackRecord);
      expect(replays).toHaveLength(2);
      for (const r of replays) expect(Math.abs(r.errorDays!)).toBeLessThanOrEqual(3);
    });
  }
});
