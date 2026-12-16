import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { planScopeCut } from '../../src/engine/cut';
import { replayAll } from '../../src/engine/replay';
import { replayStart, timelapse, timelineEvents } from '../../src/engine/timelapse';
import { sampleTeam } from '../../static/forecast-ui/src/sample';

describe('the sample team', () => {
  for (const now of ['2026-12-15T12:00:00.000Z', '2027-03-10T12:00:00.000Z', '2027-06-04T12:00:00.000Z']) {
    it(`shows everything Shipcast does, whatever the day (${now.slice(0, 10)})`, () => {
      const { data, trackRecord } = sampleTeam(now);
      const f = forecastRelease(data);
      expect(f.lowConfidence).toBe(false);
      expect(f.weather).not.toBe('sunny');
      expect(f.fronts).toHaveLength(1);
      expect(f.chanceWithoutFronts! - f.chanceByDue!).toBeGreaterThanOrEqual(0.15);
      expect(f.risks.map((r) => r.signals[0].code)).toEqual(expect.arrayContaining(['blocked', 'stale', 'reopened', 'added-late']));
      expect(planScopeCut(data).status).toBe('found');
      const replays = replayAll(trackRecord);
      expect(replays).toHaveLength(2);
      for (const r of replays) expect(Math.abs(r.errorDays!)).toBeLessThanOrEqual(3);
    });

    it(`sample replay forms a storm (${now.slice(0, 10)})`, () => {
      const { data } = sampleTeam(now);
      const frames = timelapse(data);
      expect(frames[0].chance).toBeGreaterThanOrEqual(0.75);
      expect(frames.at(-1)!.chance).toBeLessThan(0.5);
      const events = timelineEvents(data, replayStart(data));
      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'waiting', keys: ['PLT-48'] })]));
      expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(['finished', 'added', 'reopened']));
    });
  }
});
