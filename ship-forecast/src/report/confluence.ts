// The weekly forecast report as a Confluence page, in Confluence's storage format
// (XHTML with ac: macros). Pure: the resolver supplies the forecast and posts the page.
import type { Forecast } from '../engine/forecast';
import {
  describeChange,
  describeForecast,
  describeFront,
  describeFrontCost,
  describeLanding,
  describeReplay,
  describeSignals,
  describeTrackRecord,
  formatDay,
  formatPercent,
} from '../engine/narrate';
import type { Replay } from '../engine/replay';
import type { DayString, ReleaseInfo } from '../engine/types';
import type { Change } from '../engine/warning';
import type { Weather } from '../engine/weather';

export interface ReportInput {
  projectKey: string;
  release: ReleaseInfo;
  forecast: Forecast;
  change: Change | null;
  replays: Replay[];
  /** The person's own calendar day. */
  madeOn: DayString;
}

/** How many of the riskiest tickets the report lists. */
const REPORT_RISKS = 5;

const PANEL: Record<Weather, string> = { sunny: 'tip', cloudy: 'note', storm: 'warning' };
const WEATHER_WORD: Record<Weather, string> = { sunny: 'Sunny', cloudy: 'Cloudy', storm: 'Storm' };

export function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const p = (text: string) => `<p>${esc(text)}</p>`;
const macro = (name: string, params: Record<string, string>, body?: string) =>
  `<ac:structured-macro ac:name="${name}">` +
  Object.entries(params)
    .map(([k, v]) => `<ac:parameter ac:name="${k}">${esc(v)}</ac:parameter>`)
    .join('') +
  (body !== undefined ? `<ac:rich-text-body>${body}</ac:rich-text-body>` : '') +
  `</ac:structured-macro>`;

export function buildReport({ projectKey, release, forecast: f, change, replays, madeOn }: ReportInput): { title: string; body: string } {
  const text = describeForecast(f, release.name);
  const day = (d: DayString | null) => (d ? formatDay(d, madeOn) : 'not within a year');
  const title = `${release.name} forecast, ${formatDay(madeOn)}, ${madeOn.slice(0, 4)}`;

  const parts: string[] = [];
  parts.push(
    `<p><em>${esc(
      `Made by Shipcast from ${projectKey} in Jira on ${formatDay(madeOn)}. A snapshot: the live forecast is on the project's Shipcast page.`,
    )}</em></p>`,
  );

  // The weather, in the panel colour that matches it.
  if (f.weather && f.chanceByDue !== null && f.dueDate) {
    const head = `${WEATHER_WORD[f.weather]}: ${formatPercent(f.chanceByDue)} chance ${release.name} ships by ${formatDay(f.dueDate, madeOn)}`;
    parts.push(macro(PANEL[f.weather], { title: head }, p(text.likely)));
  } else {
    parts.push(macro('info', { title: text.headline.replace(/\.$/, '') }, p(text.likely)));
  }
  if (text.confidence) parts.push(p(text.confidence));
  if (change) parts.push(`<p><strong>Since last week:</strong> ${esc(describeChange(change, release.name))}</p>`);

  if (f.fronts.length > 0) {
    parts.push('<h2>Waiting on other teams</h2>');
    for (const front of f.fronts) parts.push(p(describeFront(front, madeOn)));
    const cost = describeFrontCost(f, release.name);
    if (cost) parts.push(p(cost));
  }

  parts.push('<h2>When it lands</h2>');
  parts.push(p(describeLanding(f)));
  const rows: [string, string][] = [
    ['Due date', f.dueDate ? formatDay(f.dueDate, madeOn) : 'None set'],
    ['Most likely done', day(f.p50)],
    ['85% sure by', f.p85 ? `${day(f.p85)} (${formatPercent(f.p85Chance ?? 0.85)} by then)` : day(f.p85)],
    ['95% sure by', f.p95 ? `${day(f.p95)} (${formatPercent(f.p95Chance ?? 0.95)} by then)` : day(f.p95)],
    ['Tickets left', `${f.remaining} of ${f.total}`],
    ['Team pace', `About ${f.throughputPerWeek.toFixed(1)} tickets a week`],
  ];
  parts.push(`<table><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`);

  parts.push('<h2>Biggest risks</h2>');
  const risks = f.risks.slice(0, REPORT_RISKS);
  if (risks.length === 0) parts.push(p('No risky tickets right now.'));
  else
    parts.push(
      // The Jira card shows the key, summary and status, so only the reasons are added.
      '<table><tbody><tr><th>Ticket</th><th>Why it is a risk</th></tr>' +
        risks
          .map(
            (r) =>
              `<tr><td>${macro('jira', { key: r.key })}</td><td>${esc(describeSignals(r.signals))}</td></tr>`,
          )
          .join('') +
        '</tbody></table>',
    );

  parts.push('<h2>Track record</h2>');
  parts.push(p(describeTrackRecord(replays)));
  if (replays.length > 0) parts.push(`<ul>${replays.map((r) => `<li>${esc(describeReplay(r))}</li>`).join('')}</ul>`);

  parts.push(
    p(
      `How it works: Shipcast replays the team's real finishing pace from the last 12 weeks in ${f.runs.toLocaleString('en-US')} simulated futures. Nothing in Jira was changed to make this page.`,
    ),
  );

  return { title, body: parts.join('') };
}
