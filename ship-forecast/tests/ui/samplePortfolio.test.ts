import { describe, expect, it } from 'vitest';
import { portfolioLinks } from '../../src/engine/portfolio';
import { samplePortfolio, shouldOfferSample } from '../../static/forecast-ui/src/samplePortfolio';

describe('the sample portfolio', () => {
  for (const now of ['2026-12-15T12:00:00.000Z', '2027-03-10T12:00:00.000Z', '2027-06-04T12:00:00.000Z']) {
    it(`has four releases and two fronts (${now.slice(0, 10)})`, () => {
      const items = samplePortfolio(now);
      expect(items.map((i) => [i.projectName, i.release.name, i.forecast.weather])).toEqual([
        ['Checkout', 'Spring launch', 'storm'],
        ['Platform', 'Infra hardening', 'cloudy'],
        ['Mobile', 'App 5.0', 'sunny'],
        ['Data', 'Pipelines Q1', 'cloudy'],
      ]);
      expect(portfolioLinks(items).map((l) => [l.from, l.to, l.blocker])).toEqual([
        ['PLT', 'CHK', 'PLT-48'],
        ['DATA', 'MOB', 'DATA-12'],
      ]);
      for (const i of items) expect(i.forecast.lowConfidence).toBe(false);
    });
  }

  it('offers the sample under two releases', () => {
    expect(shouldOfferSample(0)).toBe(true);
    expect(shouldOfferSample(1)).toBe(true);
    expect(shouldOfferSample(2)).toBe(false);
  });
});
