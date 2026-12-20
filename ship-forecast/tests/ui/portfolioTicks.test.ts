import { describe, expect, it } from 'vitest';
import { showsTickLabel } from '../../static/forecast-ui/src/portfolioTicks';

describe('showsTickLabel', () => {
  it('hides a week label that would run into the Today label', () => {
    expect(showsTickLabel(222, 200)).toBe(false);
  });

  it('keeps a week label with room to spare', () => {
    expect(showsTickLabel(260, 200)).toBe(true);
  });
});
