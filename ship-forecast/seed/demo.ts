// The importable demo teams: one JSON file for Jira's built-in importer
// (System > External system import > JSON), with every date relative to the day it is
// imported, so the same file works on any day.
//
//   npx tsx seed/demo.ts               write ../demo/shipcast-demo.json
//   npx tsx seed/demo.ts --calibrate 15   look for a seed (with 15 open tickets) that tells the story on every weekday
//
// This is demo data only. Nothing here is used by the shipped forecast logic.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { planScopeCut } from '../src/engine/cut';
import { forecastRelease } from '../src/engine/forecast';
import { mulberry32, type Rng } from '../src/engine/rng';
import type { TrackRecordData } from '../src/engine/replay';
import type { ForecastData, StatusCategory } from '../src/engine/types';

// ---------- the importer's format ----------

/** Projects made by the importer use Jira's classic workflow, so these are its status names and ids. */
type Status = 'Open' | 'In Progress' | 'Resolved';
const STATUS_ID: Record<Status, string> = { Open: '1', 'In Progress': '3', Resolved: '5' };
const CATEGORY: Record<Status, StatusCategory> = { Open: 'new', 'In Progress': 'indeterminate', Resolved: 'done' };

interface DemoIssue {
  externalId: string;
  summary: string;
  issueType: 'Task' | 'Story' | 'Bug';
  status: Status;
  resolution?: 'Done';
  created: string;
  updated: string;
  resolutionDate?: string;
  fixedVersions?: string[];
  history?: { created: string; items: { fieldType: 'jira'; field: 'status'; from: string; fromString: string; to: string; toString: string }[] }[];
}

interface DemoVersion {
  name: string;
  released: boolean;
  startDate: string;
  releaseDate: string;
}

export interface DemoFile {
  projects: { name: string; key: string; type: 'software'; versions: DemoVersion[]; issues: DemoIssue[] }[];
  links: { name: 'Blocks'; sourceId: string; destinationId: string }[];
}

/** "n days before the import" (negative n: after it), the way the importer writes it. */
const ago = (n: number) => `P${-n}D`;

// ---------- the story ----------

export const PAY = { key: 'SCPAY', name: 'Demo Payments' };
export const PLT = { key: 'SCPLT', name: 'Demo Platform' };
export const RELEASE = 'v2.0 Launch';
const HISTORY = 140;
const BLOCKER = 'Raise payment API rate limits';

// Past and current releases: started and due this many days before the import.
const V18 = { name: 'v1.8', start: 98, due: 63 };
const V19 = { name: 'v1.9', start: 62, due: 28 };
const V20 = { name: RELEASE, start: 27, due: -14 };
const V21 = { name: 'v2.1', start: -15, due: -42 };

const WAITING = 'Apple Pay button on checkout';
const REOPENED = 'Split payments between two cards';
const OPEN_WORK = [
  WAITING, REOPENED, 'Google Pay button on checkout', 'Payment links for invoices', 'Checkout: saved address picker',
  'Order confirmation page redesign', 'Localized currency display', 'Receipt PDF download', 'Promo codes at checkout',
  'Checkout analytics events', 'Guest checkout email capture', 'Express checkout for returning users',
  'Instalments for orders over $200', 'Tip jar for marketplace sellers', 'Refund button on the order page',
  'Card expiry reminders', 'Payment method icons', 'Checkout load time budget',
];
const PAY_DONE = [
  'Card form validation messages', 'Retry failed payouts', 'Currency rounding in invoices', 'Payment method list sorting',
  'Fraud score logging', 'Settlement report CSV export', 'Ledger reconciliation job', 'Webhook signature check',
  'Saved cards: delete flow', 'Merchant onboarding checklist', 'Dispute evidence upload', 'Tax line items on receipts',
  'Refund status in order history', 'Idempotency keys for charges', 'Payout schedule settings', '3-D Secure challenge screen',
  'Transaction search by amount', 'Chargeback alert email', 'Billing address autocomplete', 'Double submit on the pay button',
  'Pagination for the transactions API', 'Dark mode for checkout', 'Error codes in the payments SDK', 'Audit log for refunds',
  'Statement descriptor setting', 'Timezone in daily totals', 'Accessibility pass on checkout', 'Card brand icons',
];
const PLT_DONE = [
  'Upgrade Postgres to 16', 'Rotate service certificates', 'Kafka consumer lag alerts', 'Terraform module for queues',
  'CI cache for the monorepo', 'Load test the payment API', 'Feature flag cleanup', 'Zero-downtime deploys for the API',
  'Log retention policy', 'Service mesh mTLS', 'Cost alerts per team', 'On-call runbook for payments',
];
const PLT_DOING = ['Secrets manager migration', 'Read replicas for reporting', 'Container image scanning'];
const PLT_NEXT = ['Blue-green deploys for workers', 'Trace sampling rules', 'Queue dead-letter dashboard', 'Rate limit alerts', 'Archive old build artifacts', 'Rename staging clusters', 'Backup restore drill'];
const PLACES = ['', ' (web)', ' (iOS)', ' (Android)', ' for EU merchants', ' in merchant admin'];

/** Unique names, in a seeded order. */
function names(rng: Rng, base: string[]): () => string {
  const all = base.flatMap((s) => PLACES.map((p) => s + p));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  let n = 0;
  return () => all[n++ % all.length];
}

export interface Knobs {
  seed: number;
  /** Tickets still open in v2.0 Launch. */
  open: number;
  /** Platform's To Do tickets ranked above the one Payments waits on. */
  ahead: number;
}

/** The story's settings, found with --calibrate. */
export const KNOBS: Knobs = { seed: 46, open: 17, ahead: 7 };

export function buildDemo({ seed, open, ahead }: Knobs): DemoFile {
  const rng = mulberry32(seed);
  let id = 1;
  const type = () => (rng() < 0.25 ? 'Bug' : rng() < 0.5 ? 'Task' : 'Story');
  // `planned`: the ticket existed at least this many days before the import (most of a past release was
  // planned up front, so replaying it from two weeks out is a fair test).
  const finished = (summary: string, day: number, version?: string, planned = 0): DemoIssue => ({
    externalId: String(id++), summary, issueType: type(), status: 'Resolved', resolution: 'Done',
    created: ago(Math.max(planned, day + 3 + Math.floor(rng() * 9))), updated: ago(day), resolutionDate: ago(day),
    ...(version && { fixedVersions: [version] }),
  });
  const unfinished = (summary: string, status: Status, created: number, version?: string): DemoIssue => ({
    externalId: String(id++), summary, issueType: 'Story', status, created: ago(created), updated: ago(1),
    ...(version && { fixedVersions: [version] }),
  });
  /** How many tickets a team finishes on one calendar day, given its chances of 0, 1, 2… */
  const count = (chances: number[]) => {
    let r = rng();
    let n = 0;
    while (n < chances.length - 1 && r >= chances[n]) r -= chances[n++];
    return n;
  };

  const payName = names(rng, PAY_DONE);
  const pay: DemoIssue[] = [];
  for (let day = HISTORY; day >= 1; day--) {
    const version = day > V18.start ? undefined : day >= V18.due ? V18.name : day >= V19.due ? V19.name : V20.name;
    for (let n = count([0.2, 0.45, 0.25, 0.1]); n > 0; n--) {
      const past = [V18, V19].find((v) => v.name === version);
      // Every sixth ticket of a past release may still be a late addition; nothing joined v2.0 in the last week.
      pay.push(finished(payName(), day, version, past ? (id % 6 !== 0 ? past.due + 16 : 0) : 12));
    }
  }
  OPEN_WORK.slice(0, open).forEach((summary, i) => {
    const issue = unfinished(summary, i % 3 === 0 ? 'In Progress' : 'Open', V20.start - (i % 5), V20.name);
    if (summary === REOPENED) {
      const move = (day: number, from: Status, to: Status) => ({
        created: ago(day),
        items: [{ fieldType: 'jira' as const, field: 'status' as const, from: STATUS_ID[from], fromString: from, to: STATUS_ID[to], toString: to }],
      });
      issue.history = [move(6, 'Open', 'Resolved'), move(4, 'Resolved', 'Open')];
    }
    pay.push(issue);
  });
  for (const s of ['Payouts dashboard v2', 'Multi-currency wallets', 'Subscription billing']) pay.push(unfinished(s, 'Open', 20, V21.name));

  const pltName = names(rng, PLT_DONE);
  const plt: DemoIssue[] = [];
  for (let day = HISTORY; day >= 1; day--) {
    for (let n = count([0.45, 0.4, 0.15]); n > 0; n--) plt.push(finished(pltName(), day));
  }
  const hardening = 'API hardening';
  for (const s of PLT_DOING) plt.push(unfinished(s, 'In Progress', 14, hardening));
  // Tickets import in order, so this is also the backlog (rank) order.
  const queue = [...PLT_NEXT];
  queue.splice(ahead, 0, BLOCKER);
  for (const s of queue) plt.push(unfinished(s, 'Open', 12, s === BLOCKER ? hardening : undefined));

  const version = (v: { name: string; start: number; due: number }): DemoVersion => ({
    name: v.name, released: v.due > 0, startDate: ago(v.start), releaseDate: ago(v.due),
  });
  return {
    projects: [
      { ...PAY, type: 'software', versions: [V18, V19, V20, V21].map(version), issues: pay },
      { ...PLT, type: 'software', versions: [version({ name: hardening, start: 20, due: -21 })], issues: plt },
    ],
    links: [{ name: 'Blocks', sourceId: plt.find((i) => i.summary === BLOCKER)!.externalId, destinationId: pay.find((i) => i.summary === WAITING)!.externalId }],
  };
}

// ---------- what Shipcast sees after the import ----------

const DAY_MS = 86_400_000;

/**
 * The file as the app reads it back from Jira: imported at `importedAt`, opened at `now`.
 * Jira stamps "updated" and the blocker link with the import time and leaves everyone unassigned.
 */
export function afterImport(file: DemoFile, importedAt: string, now: string): { data: ForecastData; trackRecord: TrackRecordData } {
  const iso = (rel: string) => new Date(Date.parse(importedAt) + Number(/^P(-?\d+)D$/.exec(rel)![1]) * DAY_MS).toISOString();
  const [pay, plt] = file.projects;
  const keyed = (p: DemoFile['projects'][number]) => p.issues.map((i, n) => ({ ...i, key: `${p.key}-${n + 1}` }));
  const payIssues = keyed(pay);
  const pltIssues = keyed(plt);
  const release = (v: DemoVersion) => ({ id: v.name, name: v.name, released: v.released, startDate: iso(v.startDate).slice(0, 10), releaseDate: iso(v.releaseDate).slice(0, 10) });
  const resolvedOf = (issues: DemoIssue[], days = Infinity) =>
    issues.flatMap((i) => (i.resolutionDate ? [iso(i.resolutionDate)] : [])).filter((r) => Date.parse(r) >= Date.parse(now) - days * DAY_MS).sort();
  const inRelease = payIssues.filter((i) => i.fixedVersions?.includes(RELEASE));
  const link = file.links[0];
  const blocker = pltIssues.find((i) => i.externalId === link.sourceId)!;
  const todo = pltIssues.filter((i) => i.status === 'Open');

  return {
    data: {
      release: release(pay.versions.find((v) => v.name === RELEASE)!),
      issues: inRelease.filter((i) => i.status !== 'Resolved').map((i) => {
        const reopenedAt = (i.history ?? []).filter((h) => h.items[0].from === STATUS_ID.Resolved).map((h) => iso(h.created));
        return {
          key: i.key, summary: i.summary, statusName: i.status, statusCategory: CATEGORY[i.status], assigneeName: null,
          created: iso(i.created), updated: importedAt, resolved: null,
          blockedBy: i.externalId === link.destinationId ? [{ key: blocker.key, done: false, linkedAt: importedAt }] : [],
          reopenCount: reopenedAt.length, addedToReleaseAt: null, reopenedAt,
        };
      }),
      doneCount: inRelease.filter((i) => i.status === 'Resolved').length,
      recentlyDone: inRelease.filter((i) => i.resolutionDate).map((i) => ({ key: i.key, created: iso(i.created), resolved: iso(i.resolutionDate!), addedToReleaseAt: null })),
      historyResolved: resolvedOf(payIssues, 91),
      firstResolved: resolvedOf(payIssues)[0],
      historyDays: 84,
      now,
      otherTeams: [{
        projectKey: plt.key, projectName: plt.name, historyResolved: resolvedOf(pltIssues, 91), firstResolved: resolvedOf(pltIssues)[0],
        inProgress: pltIssues.filter((i) => i.status === 'In Progress').length,
        blockers: [{ key: blocker.key, summary: blocker.summary, statusCategory: 'new', ahead: todo.indexOf(blocker) }],
      }],
    },
    trackRecord: {
      releases: pay.versions.filter((v) => v.released).map((v) => ({
        release: release(v),
        tickets: payIssues.filter((i) => i.fixedVersions?.includes(v.name)).map((i) => ({ key: i.key, created: iso(i.created), resolved: iso(i.resolutionDate!) })),
      })),
      projectResolved: resolvedOf(payIssues), firstResolved: resolvedOf(payIssues)[0], historyDays: 84,
    },
  };
}

// ---------- command line ----------

/** The forecast on the import day and two days later, for an import on each day of one week. */
function week(file: DemoFile, runs?: number) {
  return Array.from({ length: 7 }, (_, d) => [0, 2].map((later) => {
    const at = (n: number) => new Date(Date.UTC(2027, 0, 11 + n, 17)).toISOString();
    const { data } = afterImport(file, at(d), at(d + later));
    const f = forecastRelease(data, runs ? { runs } : {});
    return { data, f };
  })).flat();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--calibrate')) {
    const found: { score: number; knobs: Knobs; line: string }[] = [];
    const open = Number(process.argv[process.argv.indexOf('--calibrate') + 1]) || KNOBS.open;
    for (let ahead = 0; ahead <= 7; ahead++) for (let seed = 1; seed <= 60; seed++) {
      const knobs = { seed, open, ahead };
      const days = week(buildDemo(knobs), 800);
      const chance = days.map(({ f }) => f.chanceByDue!);
      const without = days.map(({ f }) => f.chanceWithoutFronts!);
      if (Math.max(...chance) > 0.48 || Math.min(...chance) < 0.08) continue;
      if (Math.min(...without.map((w, i) => w - chance[i])) < 0.12) continue;
      const cuts = days.map(({ data }) => planScopeCut(data));
      if (cuts.some((c) => c.status !== 'found' || c.keys.length > 4)) continue;
      const most = Math.max(...cuts.map((c) => c.keys.length));
      const score = Math.max(...chance) - Math.min(...chance) + most * 0.05;
      found.push({ score, knobs, line: `chance ${chance.map((c) => Math.round(c * 100)).join(' ')} | cuts ${cuts.map((c) => c.keys.length).join(' ')}` });
    }
    for (const x of found.sort((a, b) => a.score - b.score).slice(0, 10)) console.log(JSON.stringify(x.knobs), x.line);
  } else {
    const file = buildDemo(KNOBS);
    for (const { data, f } of week(file)) {
      const cut = planScopeCut(data);
      console.log(`${data.now.slice(0, 10)}: ${Math.round(f.chanceByDue! * 100)}% ${f.weather}; without the wait ${Math.round(f.chanceWithoutFronts! * 100)}%; ${cut.status} ${cut.keys.join(', ')} -> ${Math.round((cut.after?.chanceByDue ?? 0) * 100)}%`);
    }
    const out = new URL('../../demo/shipcast-demo.json', import.meta.url);
    mkdirSync(new URL('./', out), { recursive: true });
    writeFileSync(out, JSON.stringify(file, null, 1) + '\n');
    console.log(`wrote ${out.pathname} (${file.projects.map((p) => `${p.issues.length} ${p.name}`).join(', ')})`);
  }
}
