import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { describeForecast, formatDay, formatPercent } from '../../src/engine/narrate';
import { data, issue, release, steadyHistory } from '../fixtures';

const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`A-${i + 1}`));

describe('formatDay', () => {
  it('reads like a person would say it', () => {
    expect(formatDay('2026-12-24')).toBe('Thu, Dec 24');
    expect(formatDay('2027-01-08')).toBe('Fri, Jan 8');
  });
});

describe('formatPercent', () => {
  it('rounds, but never claims certainty that the simulation did not show', () => {
    expect(formatPercent(0.414)).toBe('41%');
    expect(formatPercent(1)).toBe('100%');
    expect(formatPercent(0.996)).toBe('99%');
    expect(formatPercent(0.004)).toBe('1%');
    expect(formatPercent(0)).toBe('0%');
  });
});

describe('describeForecast', () => {
  it('leads with the chance and the due date', () => {
    const f = forecastRelease(data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-17' }) }));
    const text = describeForecast(f, 'v2.0 Launch');
    expect(text.headline).toBe("There's a 0% chance v2.0 Launch ships by Thu, Dec 17.");
    expect(text.likely).toBe('Most likely done Fri, Dec 18. 85% sure by Fri, Dec 18.');
  });

  it('names the top reasons in plain words', () => {
    const issues = [...open(3), issue('B-1', { blockedBy: [{ key: 'B-9', done: false }] })];
    const f = forecastRelease(data({ issues, historyResolved: steadyHistory(2) }));
    expect(describeForecast(f, 'v2.0').reasons).toEqual(['B-1 Ticket B-1: Blocked by B-9, which isn\'t done']);
  });

  it('says when there is no due date', () => {
    const f = forecastRelease(data({ issues: open(2), historyResolved: steadyHistory(2), release: release({ releaseDate: null }) }));
    expect(describeForecast(f, 'v2.0').headline).toBe('v2.0 has no due date. Most likely done Mon, Dec 14.');
  });

  it('says when everything is done', () => {
    const f = forecastRelease(data({ issues: [], doneCount: 4, historyResolved: steadyHistory(2) }));
    expect(describeForecast(f, 'v2.0').headline).toBe('Every ticket in v2.0 is done.');
  });

  it('flags low confidence', () => {
    const f = forecastRelease(data({ issues: open(4) }));
    expect(describeForecast(f, 'v2.0').confidence).toMatch(/^Low confidence/);
    const g = forecastRelease(data({ issues: open(4), historyResolved: steadyHistory(2) }));
    expect(describeForecast(g, 'v2.0').confidence).toBeNull();
  });
});
