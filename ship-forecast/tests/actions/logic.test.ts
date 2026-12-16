import { describe, expect, it } from 'vitest';
import { appPageUrl, forecastAnswer, localNoon, noticeFor, parseTicketKeys, pickRelease, risksAnswer, scopeCutAnswer } from '../../src/actions/logic';
import { forecastRelease } from '../../src/engine/forecast';
import { data, issue, otherTeam, release, steadyHistory } from '../fixtures';

const releases = [
  release({ id: '1', name: 'v2.0 Launch', releaseDate: '2026-12-24' }),
  release({ id: '2', name: 'v2.1', releaseDate: '2027-01-22' }),
  release({ id: '3', name: 'Backlog bucket', releaseDate: null }),
];

describe('pickRelease', () => {
  it('matches by exact name, ignoring case', () => {
    expect(pickRelease(releases, 'V2.1')).toMatchObject({ id: '2' });
  });
  it('matches by id', () => {
    expect(pickRelease(releases, '3')).toMatchObject({ id: '3' });
  });
  it('matches a partial name when only one release contains it', () => {
    expect(pickRelease(releases, 'launch')).toMatchObject({ id: '1' });
  });
  it('defaults to the soonest release with a due date', () => {
    expect(pickRelease(releases, undefined)).toMatchObject({ id: '1' });
    expect(pickRelease(releases, '  ')).toMatchObject({ id: '1' });
  });
  it('explains when nothing matches, listing what exists', () => {
    const r = pickRelease(releases, 'v9');
    expect(r).toEqual({ error: 'No open release matches "v9". Open releases: v2.0 Launch, v2.1, Backlog bucket.' });
  });
  it('asks to be specific when a partial name is ambiguous', () => {
    expect(pickRelease(releases, 'v2')).toEqual({ error: 'More than one release matches "v2": v2.0 Launch, v2.1. Which one?' });
  });
  it('explains when there are no open releases', () => {
    expect(pickRelease([], undefined)).toEqual({ error: 'There are no open releases.' });
  });
});

describe('parseTicketKeys', () => {
  it('accepts commas, spaces and lower case', () => {
    expect(parseTicketKeys('pay-154, PAY-155  pay-160')).toEqual(['PAY-154', 'PAY-155', 'PAY-160']);
  });
  it('drops anything that is not a ticket key, and duplicates', () => {
    expect(parseTicketKeys('PAY-1; drop table; PAY-1 x-')).toEqual(['PAY-1']);
  });
});

describe('answers', () => {
  const issues = [...Array.from({ length: 9 }, (_, i) => issue(`PAY-${i + 1}`)), issue('PAY-20', { blockedBy: [{ key: 'PAY-30', done: false }] })];
  const input = data({ issues, historyResolved: steadyHistory(2), release: release({ name: 'v2.0 Launch', releaseDate: '2026-12-18' }) });

  it('forecastAnswer leads with the sentence and carries the numbers', () => {
    const a = forecastAnswer(forecastRelease(input), input.release);
    expect(a.answer).toMatch(/^There's a \d+% chance v2.0 Launch ships by Fri, Dec 18\./);
    expect(a.answer).toContain('PAY-20');
    expect(a).toMatchObject({ release: 'v2.0 Launch', dueDate: '2026-12-18', ticketsLeft: 10 });
    expect(typeof a.chanceByDueDate).toBe('number');
  });

  it('forecastAnswer puts a storm warning right after the headline and reports the earlier chance', () => {
    const warn = { since: '2026-12-07', before: 0.8, now: 0.41, warning: true, added: ['PAY-70'], finished: 0, paceBefore: 10, paceNow: 10, remaining: 10 };
    const a = forecastAnswer(forecastRelease(input), input.release, warn);
    const [headline, second] = a.answer.split(/(?<=\.) /);
    expect(headline).toMatch(/^There's a \d+% chance/);
    expect(second).toBe('Storm warning: the chance v2.0 Launch ships on time fell from 80% to 41% since Mon, Dec 7.');
    expect(a.answer).toContain('1 ticket was added (PAY-70)');
    expect(a).toMatchObject({ stormWarning: true, chanceAWeekAgo: 80 });

    const calm = forecastAnswer(forecastRelease(input), input.release, { ...warn, before: 0.4, now: 0.42, warning: false });
    expect(calm.answer).not.toContain('Storm warning');
    expect(calm).toMatchObject({ stormWarning: false, chanceAWeekAgo: 40 });
  });

  it('risksAnswer lists reasons, or says there are none', () => {
    expect(risksAnswer(forecastRelease(input), input.release).answer).toContain("PAY-20 Ticket PAY-20: Blocked by PAY-30, which isn't done");
    const calm = data({ issues: [issue('PAY-1')], historyResolved: steadyHistory(2) });
    expect(risksAnswer(forecastRelease(calm), calm.release).answer).toBe('No risky tickets in v2.0 Launch right now.');
  });

  it('scopeCutAnswer compares before and after, and names keys it did not find', () => {
    const before = forecastRelease(input);
    const after = forecastRelease(input, { excludeKeys: ['PAY-20', 'PAY-1'] });
    const a = scopeCutAnswer(before, after, input.release, ['PAY-20', 'PAY-1'], ['PAY-99']);
    expect(a.answer).toMatch(/^Leaving out PAY-20 and PAY-1 moves v2.0 Launch from \d+% to \d+% by Fri, Dec 18\./);
    expect(a.answer).toContain('PAY-99 is not an open ticket in v2.0 Launch, so it was ignored.');
    expect(a.answer).toContain('Nothing was changed in Jira.');
    expect(a.chanceAfter).toBeGreaterThanOrEqual(a.chanceBefore!);
  });
});

describe('localNoon', () => {
  // 2026-12-15 03:30 UTC is still the evening of Dec 14 in Denver, but Dec 15 in Madrid.
  const instant = new Date('2026-12-15T03:30:00.000Z');
  it("uses the person's own calendar day", () => {
    expect(localNoon('America/Denver', instant)).toBe('2026-12-14T12:00:00.000Z');
    expect(localNoon('Europe/Madrid', instant)).toBe('2026-12-15T12:00:00.000Z');
  });
  it('falls back to the UTC day for a missing or unknown time zone', () => {
    expect(localNoon(undefined, instant)).toBe('2026-12-15T12:00:00.000Z');
    expect(localNoon('Not/AZone', instant)).toBe('2026-12-15T12:00:00.000Z');
  });
});

describe('answers when work waits on another team', () => {
  const d = data({
    issues: [issue('A-1', { blockedBy: [{ key: 'P-7', done: false }] }), issue('A-2')],
    historyResolved: steadyHistory(2),
    release: release({ releaseDate: '2026-12-18' }),
    otherTeams: [otherTeam({ blockers: [{ key: 'P-7', summary: 'Raise API limits', statusCategory: 'new', ahead: 4 }] })],
  });
  const f = forecastRelease(d);

  it('the forecast names the storm front and what it costs', () => {
    const a = forecastAnswer(f, d.release);
    expect(a.answer).toContain(
      "Storm front: A-1 is waiting on Platform's P-7, Raise API limits. Platform has a 0% chance of finishing it by Thu, Dec 17 (most likely Fri, Dec 18).",
    );
    expect(a.answer).toContain('Without waiting on Platform, v2.0 Launch would be at 100%.');
    expect(a.chanceWithoutWaitingOnOtherTeams).toBe(100);
    expect(a.waitingOnOtherTeams).toEqual([
      { ticket: 'P-7', summary: 'Raise API limits', team: 'Platform', blocks: ['A-1'], chanceInTime: 0, neededBy: '2026-12-17', likelyDone: '2026-12-18' },
    ]);
  });

  it('notice for a front', () => {
    const n = noticeFor(d, 'p-7', { projectName: 'Payments', pageUrl: null });
    expect(n).toEqual({
      ticket: 'P-7',
      text: 'Payments v2.0 Launch (due Fri, Dec 18) is waiting on this ticket: A-1. Shipcast gives Platform a 0% chance of finishing it by Thu, Dec 17, the last day that still works for the release. Without this wait, v2.0 Launch would be at 100%.',
    });
  });

  it('refuses a key that is not a front', () => {
    expect(noticeFor(d, 'A-2', { projectName: 'Payments', pageUrl: null })).toBe(
      "A-2 isn't a ticket from another team that v2.0 Launch is waiting on, so Shipcast won't comment on it.",
    );
  });

  it('the risks list it first', () => {
    expect(risksAnswer(f, d.release).answer).toMatch(/^Storm front: A-1 is waiting on Platform's P-7/);
  });
});

describe('appPageUrl', () => {
  it("builds the project page link from the module's local id", () => {
    expect(appPageUrl('https://x.atlassian.net', 'ari:cloud:ecosystem::extension/app-1/env-2/static/shipcast-page', 'PAY')).toBe(
      'https://x.atlassian.net/jira/software/projects/PAY/apps/app-1/env-2',
    );
  });
  it('gives no link when it cannot tell', () => {
    expect(appPageUrl(undefined, 'ari:cloud:ecosystem::extension/app-1/env-2/static/p', 'PAY')).toBeNull();
    expect(appPageUrl('https://x.atlassian.net', 'something-else', 'PAY')).toBeNull();
  });
});
