import { describe, expect, it } from 'vitest';
import { forecastRelease, type Forecast } from '../../src/engine/forecast';
import { portfolioLinks, type PortfolioRelease } from '../../src/engine/portfolio';
import { data, issue, otherTeam, release, steadyHistory } from '../fixtures';

describe('portfolioLinks', () => {
  it('links each front to the team it waits on', () => {
    const d = data({
      issues: [issue('A-1', { blockedBy: [{ key: 'P-7', done: false }] }), issue('A-2')],
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2026-12-18' }),
      otherTeams: [otherTeam({ blockers: [{ key: 'P-7', summary: 'Raise API limits', statusCategory: 'new', ahead: 4 }] })],
    });
    const items: PortfolioRelease[] = [
      { projectKey: 'A', projectName: 'Apps', release: d.release, forecast: forecastRelease(d) },
      { projectKey: 'P', projectName: 'Platform', release: release({ id: '2' }), forecast: forecastRelease(data({ issues: [issue('P-9')], historyResolved: steadyHistory(1) })) },
    ];
    expect(portfolioLinks(items)).toEqual([{ from: 'P', to: 'A', blocker: 'P-7', chanceInTime: 0 }]);
  });

  it('skips fronts within the same project', () => {
    const front = { key: 'A-9', summary: 's', projectKey: 'A', projectName: 'Apps', blocks: ['A-1'], likely: null, neededBy: null, chanceInTime: null };
    const forecast = { fronts: [front] } as unknown as Forecast;
    expect(portfolioLinks([{ projectKey: 'A', projectName: 'Apps', release: release(), forecast }])).toEqual([]);
  });

  it('keeps a front without a due date, with no chance in time', () => {
    const front = { key: 'P-1', summary: 's', projectKey: 'P', projectName: 'Platform', blocks: ['A-1'], likely: null, neededBy: null, chanceInTime: null };
    const forecast = { fronts: [front] } as unknown as Forecast;
    expect(portfolioLinks([{ projectKey: 'A', projectName: 'Apps', release: release(), forecast }])).toEqual([
      { from: 'P', to: 'A', blocker: 'P-1', chanceInTime: null },
    ]);
  });
});
