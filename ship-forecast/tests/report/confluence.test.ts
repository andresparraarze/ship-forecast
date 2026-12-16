import { describe, expect, it } from 'vitest';
import { forecastRelease } from '../../src/engine/forecast';
import type { Replay } from '../../src/engine/replay';
import { buildReport } from '../../src/report/confluence';
import { data, issue, otherTeam, release, steadyHistory } from '../fixtures';

const open = (n: number) => Array.from({ length: n }, (_, i) => issue(`PAY-${i + 1}`));

const sunnyData = data({ issues: open(10), historyResolved: steadyHistory(2), release: release({ releaseDate: '2026-12-18' }) });
const stormData = data({
  issues: [issue('PAY-20', { summary: 'Fees <&> "refunds"', blockedBy: [{ key: 'PAY-30', done: false }] }), ...open(9)],
  historyResolved: steadyHistory(2),
  release: release({ releaseDate: '2026-12-17' }),
});

const replay: Replay = {
  release: 'v1.9',
  callDay: '2026-11-13',
  dueDate: '2026-11-27',
  openAtCall: 20,
  addedLater: 2,
  chanceByDue: 0.8,
  p50: '2026-11-26',
  p85: '2026-11-27',
  actualFinish: '2026-11-27',
  errorDays: 1,
  within85: true,
  shippedOnTime: true,
};

describe('buildReport', () => {
  it('titles the page with the release and the day it was made', () => {
    const r = buildReport({ projectKey: 'PAY', release: sunnyData.release, forecast: forecastRelease(sunnyData), change: null, replays: [], madeOn: '2026-12-14' });
    expect(r.title).toBe('v2.0 Launch forecast, Mon, Dec 14, 2026');
  });

  it('puts the weather in a coloured panel: sunny is a tip, a storm is a warning', () => {
    const sunny = buildReport({ projectKey: 'PAY', release: sunnyData.release, forecast: forecastRelease(sunnyData), change: null, replays: [], madeOn: '2026-12-14' });
    expect(sunny.body).toContain('<ac:structured-macro ac:name="tip">');
    expect(sunny.body).toContain('<ac:parameter ac:name="title">Sunny: 100% chance v2.0 Launch ships by Fri, Dec 18</ac:parameter>');

    const storm = buildReport({ projectKey: 'PAY', release: stormData.release, forecast: forecastRelease(stormData), change: null, replays: [], madeOn: '2026-12-14' });
    expect(storm.body).toContain('<ac:structured-macro ac:name="warning">');
    expect(storm.body).toContain('Storm: 0% chance');
  });

  it('lists the riskiest tickets as live Jira cards, with their reasons escaped', () => {
    const r = buildReport({ projectKey: 'PAY', release: stormData.release, forecast: forecastRelease(stormData), change: null, replays: [], madeOn: '2026-12-14' });
    expect(r.body).toContain('<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">PAY-20</ac:parameter></ac:structured-macro>');
    // The Jira card already shows the summary, so the table doesn't repeat it.
    expect(r.body).not.toContain('<th>Summary</th>');
    expect(r.body).not.toContain('refunds');
    expect(r.body).toContain("Blocked by PAY-30, which isn&#39;t done");
    expect(r.body).not.toContain('<&>');
  });

  it('includes what changed since last week and the track record', () => {
    const change = { since: '2026-12-07', before: 0.8, now: 0.4, warning: true, added: ['PAY-70'], finished: 0, paceBefore: 10, paceNow: 10, remaining: 10 };
    const r = buildReport({ projectKey: 'PAY', release: stormData.release, forecast: forecastRelease(stormData), change, replays: [replay], madeOn: '2026-12-14' });
    expect(r.body).toContain('Storm warning: the chance v2.0 Launch ships on time fell from 80% to 40% since Mon, Dec 7.');
    expect(r.body).toContain('Replayed from two weeks out');
    expect(r.body).toContain('Two weeks before v1.9 was due');
  });

  it('says plainly when there is nothing to replay yet', () => {
    const r = buildReport({ projectKey: 'PAY', release: sunnyData.release, forecast: forecastRelease(sunnyData), change: null, replays: [], madeOn: '2026-12-14' });
    expect(r.body).toContain('No finished releases with a due date to replay yet.');
  });
});

describe('buildReport with a storm front', () => {
  it('has a section on work waiting on other teams, with what the wait costs', () => {
    const d = data({
      issues: [issue('PAY-1', { blockedBy: [{ key: 'PLAT-7', done: false }] }), issue('PAY-2')],
      historyResolved: steadyHistory(2),
      release: release({ releaseDate: '2026-12-18' }),
      otherTeams: [otherTeam({ projectKey: 'PLAT', blockers: [{ key: 'PLAT-7', summary: 'Raise API limits', statusCategory: 'new', ahead: 4 }] })],
    });
    const r = buildReport({ projectKey: 'PAY', release: d.release, forecast: forecastRelease(d), change: null, replays: [], madeOn: '2026-12-14' });
    expect(r.body).toContain('<h2>Waiting on other teams</h2>');
    expect(r.body).toContain('PAY-1 is waiting on Platform&#39;s PLAT-7, Raise API limits.');
    expect(r.body).toContain('Without waiting on Platform, v2.0 Launch would be at 100%.');
  });

  it('has no such section when nothing waits on another team', () => {
    const r = buildReport({ projectKey: 'PAY', release: sunnyData.release, forecast: forecastRelease(sunnyData), change: null, replays: [], madeOn: '2026-12-14' });
    expect(r.body).not.toContain('Waiting on other teams');
  });
});
