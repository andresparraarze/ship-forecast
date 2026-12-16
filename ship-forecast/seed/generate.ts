// Generates the demo team's Jira data as a CSV for Jira's CSV importer, and
// checks it against the real forecast engine.
//
//   npx tsx seed/generate.ts --today 2026-12-20 --now 2026-12-21 [--seed N | --calibrate]
//
// --today  the day you import (history ends the working day before it)
// --now    when the forecast will be shown (e.g. the video recording day)
// --due    v2.0 Launch due date (default 2026-12-24)
// --open   unfinished tickets in v2.0 Launch (default 11)
// --calibrate  try seeds and pick the one closest to 41% before / 83% after cutting the top 2 risks
// --platform   instead: the Platform team (a second project) whose ticket Apple Pay waits on, checked
//              together with the already-imported PAY data (--seed, default 183) and PAY's days off
//
// This is demo data only. Nothing here is used by the shipped forecast logic.

import { mkdirSync, writeFileSync } from 'node:fs';
import { planScopeCut } from '../src/engine/cut';
import { breakdownStart, timelapse, whatMoved } from '../src/engine/timelapse';
import { forecastRelease } from '../src/engine/forecast';
import { addDays, isWorkingDay } from '../src/engine/dates';
import { describeReplay } from '../src/engine/narrate';
import { replayRelease } from '../src/engine/replay';
import { mulberry32, type Rng } from '../src/engine/rng';
import type { ForecastData, IssueSnapshot } from '../src/engine/types';

// ---------- arguments ----------

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const next = process.argv[i + 1];
  if (next && !next.startsWith('--')) {
    args.set(a.slice(2), next);
    i++;
  } else args.set(a.slice(2), 'true');
}
const TODAY = args.get('today') ?? new Date().toISOString().slice(0, 10);
const NOW = args.get('now') ?? TODAY;
const DUE = args.get('due') ?? '2026-12-24';
const OPEN = Number(args.get('open') ?? 11);
const TARGET_BEFORE = 0.41;
const TARGET_AFTER = 0.83;

// Fixed release calendar for the story.
const V18_RELEASED = '2026-10-30';
const V19_RELEASED = '2026-11-27';
const V18_START = '2026-09-21';
const V19_START = '2026-11-02';
const V20_START = '2026-11-30';

// Existing users on the Codegeist demo site, mapped in the importer.
const TEAM = ['Alana Grant', 'Mitch Davis', 'Ada Isadora', 'Kevin Campbell', 'Max Taylor'];

// ---------- model ----------

type Status = 'To Do' | 'In Progress' | 'Done';

interface SeedTicket {
  id: number;
  summary: string;
  type: 'Story' | 'Task' | 'Bug';
  status: Status;
  created: string; // ISO
  updated: string;
  resolved: string | null;
  fixVersion: string | null;
  assignee: string | null;
  /** Issue Ids this ticket blocks. */
  blocks: number[];
  labels: string[];
}

const DONE_SUMMARIES = [
  'Card form validation messages', 'Retry failed payouts', 'Currency rounding in invoices', 'Payment method list sorting',
  'Fraud score logging', 'Settlement report CSV export', 'Ledger reconciliation job', 'Webhook signature check',
  'Saved cards: delete flow', 'Merchant onboarding checklist', 'Dispute evidence upload', 'Tax line items on receipts',
  'Refund status in order history', 'Idempotency keys for charges', 'Payout schedule settings', '3-D Secure challenge screen',
  'Transaction search by amount', 'Chargeback alert email', 'Billing address autocomplete', 'Fix double-submit on pay button',
  'Pagination for transactions API', 'Dark mode for checkout', 'Error codes in payments SDK', 'Audit log for refunds',
  'Statement descriptor setting', 'Fix timezone in daily totals', 'Accessibility pass on checkout', 'Card brand icons',
  'Rate limit payment intents', 'Metrics for checkout latency',
];
const OPEN_SUMMARIES = [
  'Apple Pay button on checkout', 'Google Pay button on checkout', 'Split payments between two cards', 'Payment links for invoices',
  'Checkout: saved address picker', 'Order confirmation page redesign', 'Localized currency display', 'Receipt PDF download',
  'Promo codes at checkout', 'Instalments option for orders over $200', 'Checkout analytics events', 'Guest checkout email capture',
  'Express checkout for returning users', 'Tip jar for marketplace sellers',
];

const CONTEXTS = ['', ' (iOS)', ' (Android)', ' (web)', ' in merchant admin', ' for EU merchants'];

/** Unique finished-ticket summaries in a seeded order. */
function doneSummaries(rng: Rng): string[] {
  const all = DONE_SUMMARIES.flatMap((s) => CONTEXTS.map((c) => s + c));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

function pick<T>(rng: Rng, list: T[]): T {
  return list[Math.floor(rng() * list.length)];
}

/** Daily throughput: mostly 2–3 tickets, sometimes 1 or 4 (mean ≈ 2.5). */
function dailyCount(rng: Rng): number {
  const r = rng();
  return r < 0.15 ? 1 : r < 0.5 ? 2 : r < 0.85 ? 3 : 4;
}

const at = (day: string, hour: number) => `${day}T${String(hour).padStart(2, '0')}:${String(Math.floor(hour * 7) % 60).padStart(2, '0')}:00.000Z`;

function workingDaysBefore(day: string, n: number): string {
  let d = day;
  let left = n;
  while (left > 0) {
    d = addDays(d, -1);
    if (isWorkingDay(d)) left--;
  }
  return d;
}

function versionFor(resolvedDay: string): string {
  if (resolvedDay <= V18_RELEASED) return 'v1.8';
  if (resolvedDay <= V19_RELEASED) return 'v1.9';
  return 'v2.0 Launch';
}

function buildTeam(seed: number): SeedTicket[] {
  const rng = mulberry32(seed);
  const tickets: SeedTicket[] = [];
  const names = doneSummaries(rng);
  let id = 1;

  // 12 weeks of finished work, ending the working day before TODAY.
  for (let d = addDays(TODAY, -84); d < TODAY; d = addDays(d, 1)) {
    if (!isWorkingDay(d)) continue;
    const n = dailyCount(rng);
    for (let i = 0; i < n; i++) {
      const created = workingDaysBefore(d, 3 + Math.floor(rng() * 8));
      const resolved = at(d, 10 + Math.floor(rng() * 7));
      tickets.push({
        id: id++,
        summary: names[(id - 1) % names.length],
        type: rng() < 0.25 ? 'Bug' : rng() < 0.5 ? 'Task' : 'Story',
        status: 'Done',
        created: at(created, 9),
        updated: resolved,
        resolved,
        fixVersion: versionFor(d),
        assignee: pick(rng, TEAM),
        blocks: [],
        labels: [],
      });
    }
  }

  // The blocker: platform work outside the release that isn't done.
  const blocker: SeedTicket = {
    id: id++,
    summary: 'Platform: raise payment API rate limits',
    type: 'Task',
    status: 'In Progress',
    created: at(addDays(V20_START, 2), 9),
    updated: at(workingDaysBefore(TODAY, 1), 15),
    resolved: null,
    fixVersion: null,
    assignee: 'Mitch Davis',
    blocks: [],
    labels: ['platform'],
  };
  tickets.push(blocker);

  // Open work in v2.0 Launch. The first three are the story's risky tickets.
  const recent = at(workingDaysBefore(TODAY, 1), 14);
  const specials = ['Apple Pay button on checkout', 'Split payments between two cards', 'Instalments option for orders over $200'];
  const others = OPEN_SUMMARIES.filter((x) => !specials.includes(x));
  for (let i = 0; i < OPEN; i++) {
    const base: SeedTicket = {
      id: id++,
      summary: i < specials.length ? specials[i] : others[(i - specials.length) % others.length],
      type: 'Story',
      status: i % 2 === 0 ? 'To Do' : 'In Progress',
      created: at(addDays(V20_START, i % 5), 9),
      updated: recent,
      resolved: null,
      fixVersion: 'v2.0 Launch',
      assignee: TEAM[i % TEAM.length],
      blocks: [],
      labels: [],
    };
    if (i === 0) {
      // Blocked and quiet for 9 working days.
      base.summary = 'Apple Pay button on checkout';
      base.status = 'In Progress';
      base.updated = at(workingDaysBefore(TODAY, 9), 11);
      blocker.blocks.push(base.id);
    }
    if (i === 1) {
      // Nobody owns it and it has gone quiet. (Reopened by hand after import.)
      base.summary = 'Split payments between two cards';
      base.status = 'To Do';
      base.assignee = null;
      base.updated = at(workingDaysBefore(TODAY, 6), 11);
    }
    if (i === 2) {
      // Added to the release late (done by hand after import, so the changelog records it).
      base.summary = 'Instalments option for orders over $200';
      base.fixVersion = null;
      base.labels = ['add-to-v2.0-after-import'];
    }
    tickets.push(base);
  }

  // Next release, for "move to v2.1" what-ifs.
  for (const summary of ['Payouts dashboard v2', 'Multi-currency wallets', 'Subscription billing']) {
    tickets.push({
      id: id++, summary, type: 'Story', status: 'To Do', created: at(V20_START, 9), updated: recent,
      resolved: null, fixVersion: 'v2.1', assignee: pick(rng, TEAM), blocks: [], labels: [],
    });
  }
  return tickets;
}

// ---------- check against the engine ----------

/** What the app will see for v2.0 Launch once the manual post-import steps are done. */
function toForecastData(tickets: SeedTicket[]): ForecastData {
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const blockedBy = new Map<number, number[]>();
  for (const t of tickets) for (const b of t.blocks) blockedBy.set(b, [...(blockedBy.get(b) ?? []), t.id]);
  const inRelease = (t: SeedTicket) => t.fixVersion === 'v2.0 Launch' || t.labels.includes('add-to-v2.0-after-import');

  const open: IssueSnapshot[] = tickets
    .filter((t) => inRelease(t) && t.status !== 'Done')
    .map((t) => ({
      key: `PAY-${t.id}`,
      summary: t.summary,
      statusName: t.status,
      statusCategory: t.status === 'To Do' ? 'new' : 'indeterminate',
      assigneeName: t.assignee,
      created: t.created,
      updated: t.updated,
      resolved: null,
      blockedBy: (blockedBy.get(t.id) ?? []).map((b) => ({ key: `PAY-${b}`, done: byId.get(b)!.status === 'Done' })),
      reopenCount: t.id === tickets.find((x) => x.summary === 'Split payments between two cards' && x.status !== 'Done')?.id ? 1 : 0,
      addedToReleaseAt: t.labels.includes('add-to-v2.0-after-import') ? `${TODAY}T12:00:00.000Z` : null,
    }));

  return {
    release: { id: 'v20', name: 'v2.0 Launch', releaseDate: DUE, startDate: V20_START, released: false },
    issues: open,
    doneCount: tickets.filter((t) => inRelease(t) && t.status === 'Done').length,
    historyResolved: tickets.filter((t) => t.resolved).map((t) => t.resolved!),
    historyDays: 84,
    now: `${NOW}T15:00:00.000Z`,
  };
}

function evaluate(seed: number) {
  const tickets = buildTeam(seed);
  const data = toForecastData(tickets);
  const before = forecastRelease(data);
  const cut = before.risks.slice(0, 2).map((r) => r.key);
  const after = forecastRelease(data, { excludeKeys: cut });
  return { seed, tickets, data, before, after, cut };
}

/** What the Track record panel will say about v1.8 and v1.9 once imported. */
function replays(tickets: SeedTicket[]) {
  const resolved = tickets.filter((t) => t.resolved).map((t) => t.resolved!).sort();
  const past = [
    { id: 'v18', name: 'v1.8', startDate: V18_START, releaseDate: V18_RELEASED, released: true },
    { id: 'v19', name: 'v1.9', startDate: V19_START, releaseDate: V19_RELEASED, released: true },
  ];
  return past.map((release) =>
    replayRelease({
      release,
      tickets: tickets
        .filter((t) => t.fixVersion === release.name)
        .map((t) => ({ key: `PAY-${t.id}`, created: t.created, resolved: t.resolved })),
      projectResolved: resolved,
      firstResolved: resolved[0],
      historyDays: 84,
    }),
  );
}

// ---------- the Platform team (storm front demo) ----------

const PLATFORM_KEY = 'PLTF';
const PAY_DAYS_OFF = ['2026-12-25', '2027-01-01'];
const PLATFORM_SUMMARIES = [
  'Upgrade Postgres to 16', 'Rotate service certificates', 'Kafka consumer lag alerts', 'Terraform module for queues',
  'CI cache for the monorepo', 'Load test the payment API', 'Feature flag cleanup', 'Secrets manager migration',
  'Zero-downtime deploys for the API', 'Log retention policy', 'Read replicas for reporting', 'Service mesh mTLS',
  'Cost alerts per team', 'On-call runbook for payments', 'Container image scanning', 'Blue-green for workers',
];
const BLOCKER_SUMMARY = 'Raise payment API rate limits';

/** Platform: about one ticket a working day, three in progress, and a To Do queue with the blocker `ahead` places down. */
function buildPlatform(seed: number, ahead: number): SeedTicket[] {
  const rng = mulberry32(seed);
  const tickets: SeedTicket[] = [];
  let id = 1;
  const who = ['Mitch Davis', 'Kevin Campbell'];
  for (let d = addDays(TODAY, -84); d < TODAY; d = addDays(d, 1)) {
    if (!isWorkingDay(d)) continue;
    const r = rng();
    const n = r < 0.3 ? 0 : r < 0.65 ? 1 : r < 0.9 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const resolved = at(d, 10 + Math.floor(rng() * 7));
      tickets.push({
        id: id++, summary: `${pick(rng, PLATFORM_SUMMARIES)}${pick(rng, CONTEXTS)}`, type: rng() < 0.3 ? 'Bug' : 'Task', status: 'Done',
        created: at(workingDaysBefore(d, 4 + Math.floor(rng() * 10)), 9), updated: resolved, resolved,
        fixVersion: null, assignee: pick(rng, who), blocks: [], labels: [],
      });
    }
  }
  const recent = at(workingDaysBefore(TODAY, 1), 14);
  const open = (summary: string, status: Status): SeedTicket => ({
    id: id++, summary, type: 'Task', status, created: at(workingDaysBefore(TODAY, 12), 9), updated: recent,
    resolved: null, fixVersion: null, assignee: status === 'In Progress' ? pick(rng, who) : null, blocks: [], labels: [],
  });
  for (const summary of PLATFORM_SUMMARIES.slice(0, 3)) tickets.push(open(summary, 'In Progress'));
  // Rows import in order, so this is also the backlog (rank) order.
  const queue = PLATFORM_SUMMARIES.slice(3, 13);
  queue.splice(ahead, 0, BLOCKER_SUMMARY);
  for (const summary of queue) tickets.push(open(summary, 'To Do'));
  return tickets;
}

function evaluatePlatform(paySeed: number, seed: number, ahead: number) {
  const platform = buildPlatform(seed, ahead);
  const blocker = platform.find((t) => t.summary === BLOCKER_SUMMARY)!;
  const pay = toForecastData(buildTeam(paySeed));
  const applePay = pay.issues.find((i) => i.summary === 'Apple Pay button on checkout')!;
  const issues = pay.issues.map((i) => (i === applePay ? { ...i, blockedBy: [{ key: `${PLATFORM_KEY}-${blocker.id}`, done: false }] } : i));
  const data: ForecastData = {
    ...pay,
    issues,
    daysOff: PAY_DAYS_OFF,
    otherTeams: [
      {
        projectKey: PLATFORM_KEY,
        projectName: 'Platform',
        historyResolved: platform.filter((t) => t.resolved).map((t) => t.resolved!),
        firstResolved: null,
        inProgress: platform.filter((t) => t.status === 'In Progress').length,
        blockers: [{ key: `${PLATFORM_KEY}-${blocker.id}`, summary: BLOCKER_SUMMARY, statusCategory: 'new', ahead }],
      },
    ],
  };
  const before = forecastRelease(data);
  return { seed, ahead, platform, data, before };
}

// ---------- CSV ----------

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csvDate = (iso: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '');

function toCsv(tickets: SeedTicket[]): string {
  const header = ['Issue Id', 'Summary', 'Issue Type', 'Status', 'Resolution', 'Created', 'Updated', 'Resolved', 'Fix Version', 'Assignee', 'Labels', 'Blocks'];
  const rows = tickets.map((t) => [
    String(t.id),
    t.summary,
    t.type,
    t.status,
    t.status === 'Done' ? 'Done' : '',
    csvDate(t.created),
    csvDate(t.updated),
    csvDate(t.resolved),
    t.fixVersion ?? '',
    t.assignee ?? '',
    t.labels.join(' '),
    t.blocks.join(' '),
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

if (args.has('platform')) {
  const paySeed = Number(args.get('seed') ?? 183);
  // Aim: the wait on Platform costs v2.0 about 15 points, and Platform is about 40% likely to be in time.
  let best: ReturnType<typeof evaluatePlatform> | null = null;
  const score = (r: ReturnType<typeof evaluatePlatform>) =>
    Math.abs((r.before.fronts[0]?.chanceInTime ?? 0) - 0.4) + Math.abs((r.before.chanceWithoutFronts ?? 0) - (r.before.chanceByDue ?? 0) - 0.15);
  for (let s = 1; s <= 60; s++) for (let a = 0; a <= 8; a++) {
    const r = evaluatePlatform(paySeed, s, a);
    if (!best || score(r) < score(best)) best = r;
  }
  const { seed, ahead, platform, data, before: f } = best!;
  mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
  const file = new URL(`./out/platform-demo-${TODAY}.csv`, import.meta.url);
  writeFileSync(file, toCsv(platform));
  const pct = (x: number | null) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);
  const front = f.fronts[0];
  console.log(`platform seed ${seed}, blocker ${ahead} places down the To Do queue · forecast at ${NOW} · days off ${PAY_DAYS_OFF.join(', ')}`);
  console.log(`${platform.length} Platform tickets (${platform.filter((t) => t.resolved).length} finished in 12 weeks); blocker is ${front?.key}`);
  console.log(`v2.0: ${pct(f.chanceByDue)} (${f.weather}); without the wait ${pct(f.chanceWithoutFronts)}; Platform in time ${pct(front?.chanceInTime ?? null)} by ${front?.neededBy}, most likely ${front?.likely}`);
  const cut = planScopeCut(data);
  // The "How we got here" replay as it will look on --now: every finished v2.0 ticket, and the hand edits of import day.
  const payTickets = buildTeam(paySeed);
  const importDay = `${TODAY}T20:00:00.000Z`;
  const replayData: ForecastData = {
    ...data,
    issues: data.issues.map((i) =>
      i.summary === 'Apple Pay button on checkout'
        ? { ...i, blockedBy: i.blockedBy.map((b) => ({ ...b, linkedAt: importDay })) }
        : i.summary === 'Split payments between two cards'
          ? { ...i, reopenedAt: [importDay] }
          : i,
    ),
    recentlyDone: payTickets
      .filter((t) => t.fixVersion === 'v2.0 Launch' && t.resolved)
      .map((t) => ({ key: `PAY-${t.id}`, created: t.created, resolved: t.resolved!, addedToReleaseAt: null })),
  };
  const frames = timelapse(replayData);
  const lastSunny = breakdownStart(frames);
  const moved = whatMoved(replayData, lastSunny);
  console.log(`since ${lastSunny}`);
  console.log(`replay: ${frames.map((fr) => `${fr.day.slice(5)} ${Math.round(fr.chance * 100)}`).join(' | ')}`);
  console.log(`what moved it: ${pct(moved.from)} -> ${pct(moved.to)}: ${moved.moves.map((m) => `${m.label} ${m.points}`).join(', ')}`);
  console.log(`make it safe: ${cut.status} ${cut.keys.join(', ')} -> ${pct(cut.after?.chanceByDue ?? null)}`);
  console.log(`wrote ${file.pathname}`);
  process.exit(0);
}

// ---------- main ----------

let result = evaluate(Number(args.get('seed') ?? 1));
if (args.has('calibrate')) {
  const score = (r: ReturnType<typeof evaluate>) =>
    Math.abs((r.before.chanceByDue ?? 0) - TARGET_BEFORE) + Math.abs((r.after.chanceByDue ?? 0) - TARGET_AFTER);
  for (let s = 1; s <= 300; s++) {
    const r = evaluate(s);
    if (score(r) < score(result)) result = r;
  }
}

const { seed, tickets, before, after, cut } = result;
mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
const file = new URL(`./out/payments-demo-${TODAY}.csv`, import.meta.url);
writeFileSync(file, toCsv(tickets));

const pct = (x: number | null) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);
console.log(`seed ${seed} · import on ${TODAY} · forecast at ${NOW} · v2.0 Launch due ${DUE}`);
console.log(`${tickets.length} tickets (${tickets.filter((t) => t.resolved).length} finished in 12 weeks, ${(before.throughputPerWeek).toFixed(1)}/week)`);
console.log(`before: ${pct(before.chanceByDue)} (${before.weather}) · ${before.remaining} left · 50/85/95: ${before.p50} ${before.p85} ${before.p95}`);
console.log(`top risks: ${before.risks.slice(0, 3).map((r) => `${r.key} ${r.summary} [${r.signals.map((s) => s.code).join(',')}]`).join(' | ')}`);
console.log(`after cutting ${cut.join(', ')}: ${pct(after.chanceByDue)} (${after.weather})`);
for (const r of replays(tickets)) if (r) console.log(`track record: ${describeReplay(r)} (${r.openAtCall} open at the call, ${r.addedLater} added later)`);
console.log(`wrote ${file.pathname}`);
