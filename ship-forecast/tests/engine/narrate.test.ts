import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import { describeForecast, describeFront, describeFrontCost, describeLikely, describeSignals, describeWhatIf, formatDay, formatPercent } from '../../src/engine/narrate';
import { describeEvent, describeFrontNotice } from '../../src/engine/narrate';
import { data, issue, release, steadyHistory } from '../fixtures';

const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`A-${i + 1}`));

describe('formatDay', () => {
  it('reads like a person would say it', () => {
    expect(formatDay('2026-12-24')).toBe('Thu, Dec 24');
    expect(formatDay('2027-01-08')).toBe('Fri, Jan 8');
  });
  it('adds the year when it is not the year of the reference day', () => {
    expect(formatDay('2027-11-18', '2026-12-14')).toBe('Thu, Nov 18, 2027');
    expect(formatDay('2026-12-24', '2026-12-14')).toBe('Thu, Dec 24');
  });
});

describe('describeForecast, far-off finish', () => {
  it("says the year of a finish that falls in the next year", () => {
    const issues = Array.from({ length: 150 }, (_, i) => issue(`L-${i + 1}`));
    const f = forecastRelease(data({ issues, historyResolved: steadyHistory(1), release: release({ releaseDate: null }) }));
    expect(f.start).toBe('2026-12-14');
    expect(describeForecast(f, 'Big').headline).toMatch(/, 2027\./);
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
    // The chance by that day, not the 85% target, so it matches the day-by-day table.
    // When the likely day and the 85% day match, name the day once.
    expect(text.likely).toBe('Most likely done Fri, Dec 18, 100% sure by then.');
  });

  it('names both days when the likely day and the 85% day differ', () => {
    expect(describeLikely({ start: '2026-12-15', p50: '2026-12-21', p85: '2026-12-25', p85Chance: 0.88 })).toBe(
      'Most likely done Mon, Dec 21. 88% sure by Fri, Dec 25.',
    );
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

describe('describeWhatIf', () => {
  const input = (due: string) => data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ releaseDate: due }) });
  it('reports the change in chance', () => {
    const d = input('2026-12-24');
    const before = forecastRelease({ ...d, issues: [...open(10), ...Array.from({ length: 20 }, (_, i) => issue(`B-${i}`))] });
    const after = forecastRelease(d);
    expect(describeWhatIf(before, after, 20)).toMatch(/^Leaving out 20 tickets moves the chance from \d+% to \d+%\.$/);
  });
  it('talks about the finish date when the chance does not move', () => {
    const d = input('2027-01-29');
    const before = forecastRelease(d);
    const after = forecastRelease(d, { excludeKeys: ['A-1', 'A-2', 'A-3', 'A-4'] });
    expect(describeWhatIf(before, after, 4)).toBe(
      `Leaving out 4 tickets keeps the chance at 100%, and moves the likely finish from ${formatDay(before.p50!)} to ${formatDay(after.p50!)}.`,
    );
  });
  it('handles a release with no due date', () => {
    const d = data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ releaseDate: null }) });
    expect(describeWhatIf(forecastRelease(d), forecastRelease(d, { excludeKeys: ['A-1', 'A-2', 'A-3', 'A-4'] }), 4)).toMatch(
      /^Leaving out 4 tickets moves the likely finish from .+ to .+\.$/,
    );
  });
});

describe('describeSignals', () => {
  it('reads as one sentence: only the first reason starts with a capital', () => {
    expect(
      describeSignals([
        { code: 'blocked', weight: 3, text: "Blocked by PAY-158, which isn't done" },
        { code: 'reopened', weight: 2, text: 'Reopened once' },
        { code: 'unassigned', weight: 1, text: 'Nobody is assigned' },
      ]),
    ).toBe("Blocked by PAY-158, which isn't done; reopened once; nobody is assigned");
  });
  it('leaves a single reason as it is', () => {
    expect(describeSignals([{ code: 'unassigned', weight: 1, text: 'Nobody is assigned' }])).toBe('Nobody is assigned');
  });
});

describe('describing storm fronts', () => {
  const front = {
    key: 'PLAT-42',
    summary: 'Raise payment API rate limits',
    projectKey: 'PLAT',
    projectName: 'Platform',
    blocks: ['PAY-159'],
    likely: '2026-12-28',
    neededBy: '2026-12-23',
    chanceInTime: 0.35,
  };

  it("names the ticket waited on, the other team, and their chance of finishing it in time", () => {
    expect(describeFront(front, '2026-12-21')).toBe(
      "PAY-159 is waiting on Platform's PLAT-42, Raise payment API rate limits. Platform has a 35% chance of finishing it by Wed, Dec 23 (most likely Mon, Dec 28).",
    );
  });

  it('without a due date, says only when the other team most likely finishes it', () => {
    expect(describeFront({ ...front, blocks: ['A-1', 'A-2'], neededBy: null, chanceInTime: null }, '2026-12-21')).toBe(
      "A-1 and A-2 are waiting on Platform's PLAT-42, Raise payment API rate limits. Platform most likely finishes it Mon, Dec 28.",
    );
  });

  it('says what the wait costs the release when it costs at least 5 points', () => {
    const f = { fronts: [front], chanceByDue: 0.4, chanceWithoutFronts: 0.78 };
    expect(describeFrontCost(f, 'v2.0 Launch')).toBe('Without waiting on Platform, v2.0 Launch would be at 78%.');
    expect(describeFrontCost({ ...f, fronts: [front, { ...front, projectName: 'Data' }] }, 'v2.0 Launch')).toBe(
      'Without waiting on other teams, v2.0 Launch would be at 78%.',
    );
    expect(describeFrontCost({ ...f, chanceWithoutFronts: 0.43 }, 'v2.0 Launch')).toBeNull();
  });
});

describe('describeFront when the likely day is the day it is needed by', () => {
  it('does not repeat the date', () => {
    const front = { key: 'P-1', summary: 'Limits', projectKey: 'P', projectName: 'Platform', blocks: ['A-1'], likely: '2026-12-23', neededBy: '2026-12-23', chanceInTime: 0.54 };
    expect(describeFront(front, '2026-12-21')).toBe(
      "A-1 is waiting on Platform's P-1, Limits. Platform has a 54% chance of finishing it by Wed, Dec 23 (most likely that day).",
    );
  });
});

describe('describeEvent', () => {
  it('says what happened on a replayed day in plain words', () => {
    expect(describeEvent({ day: '2026-12-08', kind: 'finished', keys: ['A-1'] })).toBe('A-1 finished');
    expect(describeEvent({ day: '2026-12-08', kind: 'finished', keys: ['A-1', 'A-2', 'A-3'] })).toBe('3 tickets finished');
    expect(describeEvent({ day: '2026-12-08', kind: 'added', keys: ['A-4', 'A-5'] })).toBe('A-4 and A-5 added to the release');
    expect(describeEvent({ day: '2026-12-08', kind: 'reopened', keys: ['A-6'] })).toBe('A-6 reopened');
    expect(describeEvent({ day: '2026-12-08', kind: 'waiting', keys: ['P-1'] })).toBe('Now waiting on P-1');
  });
});

describe('describeFrontNotice', () => {
  const front = { key: 'PLTF-71', summary: 'Raise payment API rate limits', projectKey: 'PLTF', projectName: 'Platform', blocks: ['PAY-159'], likely: '2026-12-28', neededBy: '2026-12-23', chanceInTime: 0.4 };
  const f = { start: '2026-12-21', dueDate: '2026-12-24', chanceByDue: 0.17, chanceWithoutFronts: 0.4, fronts: [front] };
  const ctx = { projectName: 'Payments', releaseName: 'v2.0 Launch', pageUrl: 'https://x.atlassian.net/jira/software/projects/PAY/apps/a/b' };

  it('front notice names the release, the chance and the cost', () => {
    expect(describeFrontNotice(f, front, ctx)).toBe(
      'Payments v2.0 Launch (due Thu, Dec 24) is waiting on this ticket: PAY-159. Shipcast gives Platform a 40% chance of finishing it by Wed, Dec 23, the last day that still works for the release. Without this wait, v2.0 Launch would be at 40%. Forecast: https://x.atlassian.net/jira/software/projects/PAY/apps/a/b',
    );
  });

  it('leaves out the cost when the wait costs under 5 points, and the link when there is none', () => {
    expect(describeFrontNotice({ ...f, chanceWithoutFronts: 0.2 }, { ...front, blocks: ['PAY-159', 'PAY-160'] }, { ...ctx, pageUrl: null })).toBe(
      'Payments v2.0 Launch (due Thu, Dec 24) is waiting on this ticket: PAY-159, PAY-160. Shipcast gives Platform a 40% chance of finishing it by Wed, Dec 23, the last day that still works for the release.',
    );
  });

  it('without a due date, says when the other team most likely finishes it', () => {
    expect(describeFrontNotice({ ...f, dueDate: null, chanceByDue: null, chanceWithoutFronts: null }, { ...front, neededBy: null, chanceInTime: null }, { ...ctx, pageUrl: null })).toBe(
      'Payments v2.0 Launch is waiting on this ticket: PAY-159. Shipcast expects Platform to finish it around Mon, Dec 28.',
    );
  });
});
