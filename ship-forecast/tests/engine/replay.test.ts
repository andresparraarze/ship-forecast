import { describe, expect, it } from 'vitest';
import { addDays, isWorkingDay } from '../../src/engine/dates';
import { callDayFor, replayAll, replayRelease, type PastTicket } from '../../src/engine/replay';
import { describeReplay, describeTrackRecord } from '../../src/engine/narrate';
import { release } from '../fixtures';

const v19 = release({ id: '9', name: 'v1.9', startDate: '2026-11-02', releaseDate: '2026-11-27', released: true });

/** `perDay` tickets resolved at 10:00 on each working day in [from, to]. */
function resolvedDaily(from: string, to: string, perDay: number): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkingDay(d)) for (let i = 0; i < perDay; i++) out.push(`${d}T10:00:00.000Z`);
  return out;
}

// 30 tickets planned on Nov 2, finished two a day: Nov 2 .. Fri Nov 20.
const planned: PastTicket[] = resolvedDaily('2026-11-02', '2026-11-20', 2).map((resolved, i) => ({
  key: `P-${i + 1}`,
  created: '2026-11-02T09:00:00.000Z',
  resolved,
}));
// The project finished two a day for months before that too.
const project = [...resolvedDaily('2026-08-03', '2026-11-01', 2), ...planned.map((t) => t.resolved!)];

describe('callDayFor', () => {
  it('is two weeks (10 working days) before the due date', () => {
    expect(callDayFor(v19)).toBe('2026-11-13');
  });
  it('is never before the release started', () => {
    expect(callDayFor({ ...v19, startDate: '2026-11-18' })).toBe('2026-11-18');
  });
});

describe('replayRelease', () => {
  const input = { release: v19, tickets: planned, projectResolved: project, firstResolved: project[0], historyDays: 84 };

  it('forecasts from what was known two weeks out, and compares with what happened', () => {
    const r = replayRelease(input)!;
    expect(r).toMatchObject({
      release: 'v1.9',
      callDay: '2026-11-13',
      dueDate: '2026-11-27',
      openAtCall: 12,
      addedLater: 0,
      p50: '2026-11-20',
      actualFinish: '2026-11-20',
      errorDays: 0,
      within85: true,
      shippedOnTime: true,
    });
    expect(r.chanceByDue).toBe(1);
  });

  it('counts tickets added after the call, which the forecast could not have known', () => {
    const late: PastTicket[] = resolvedDaily('2026-11-23', '2026-11-24', 2).map((resolved, i) => ({
      key: `L-${i + 1}`,
      created: '2026-11-16T09:00:00.000Z',
      resolved,
    }));
    const r = replayRelease({ ...input, tickets: [...planned, ...late], projectResolved: [...project, ...late.map((t) => t.resolved!)] })!;
    expect(r.addedLater).toBe(4);
    expect(r.actualFinish).toBe('2026-11-24');
    expect(r.errorDays).toBe(2); // finished 2 working days after the forecast's most likely day
  });

  it('cannot replay a release without a due date or tickets', () => {
    expect(replayRelease({ ...input, release: { ...v19, releaseDate: null } })).toBeNull();
    expect(replayRelease({ ...input, tickets: [] })).toBeNull();
  });
});

describe('describing the track record', () => {
  const input = { release: v19, tickets: planned, projectResolved: project, firstResolved: project[0], historyDays: 84 };
  it('says what it would have said and what happened', () => {
    expect(describeReplay(replayRelease(input)!)).toBe(
      'Two weeks before v1.9 was due, Ship Forecast would have said most likely Fri, Nov 20 (85% sure by Fri, Nov 20). It finished Fri, Nov 20, the day it said.',
    );
  });
  it('sums up the releases', () => {
    const r = replayRelease(input)!;
    expect(describeTrackRecord([r, { ...r, release: 'v1.8', errorDays: -2 }])).toBe(
      'Replayed from two weeks out, the last 2 releases finished within 2 working days of the forecast.',
    );
    expect(describeTrackRecord([])).toBe('No finished releases with a due date to replay yet.');
  });
});

describe('replayAll', () => {
  it('replays each release with a due date, newest first, skipping the rest', () => {
    const v18 = release({ id: '8', name: 'v1.8', startDate: '2026-10-05', releaseDate: '2026-10-30', released: true });
    const v18tickets = resolvedDaily('2026-10-05', '2026-10-23', 2).map((resolved, i) => ({ key: `E-${i}`, created: '2026-10-05T09:00:00.000Z', resolved }));
    const out = replayAll({
      releases: [
        { release: v18, tickets: v18tickets },
        { release: { ...v19, releaseDate: null, name: 'undated' }, tickets: planned },
        { release: v19, tickets: planned },
      ],
      projectResolved: [...project, ...v18tickets.map((t) => t.resolved!)],
      firstResolved: project[0],
      historyDays: 84,
    });
    expect(out.map((r) => r.release)).toEqual(['v1.9', 'v1.8']);
  });
});
