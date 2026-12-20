// The portfolio weather map: the next release of each project on one calendar,
// with storm fronts drawn between teams when one release waits on another team's ticket.
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { router, view } from '@forge/bridge';
import { forecastRelease } from '@engine/forecast';
import { formatDay, formatPercent } from '@engine/narrate';
import { portfolioLinks, type PortfolioLink, type PortfolioRelease } from '@engine/portfolio';
import type { DayString } from '@engine/types';
import { fetchForecastDataFor, fetchPortfolio, type PortfolioResponse } from './api';
import { samplePortfolio, shouldOfferSample } from './samplePortfolio';
import { localNoon } from './time';
import { showsTickLabel } from './portfolioTicks';

type Listed = PortfolioResponse['releases'][number];

export function Portfolio() {
  const [list, setList] = useState<Listed[] | null>(null);
  const [loaded, setLoaded] = useState<Map<string, PortfolioRelease>>(new Map());
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [sample, setSample] = useState<PortfolioRelease[] | null>(null);
  const [appPath, setAppPath] = useState<string | null>(null);

  useEffect(() => {
    view
      .getContext()
      .then((c) => {
        const m = /extension\/([0-9a-z-]+)\/([0-9a-z-]+)\//i.exec((c as { localId?: string }).localId ?? '');
        if (m) setAppPath(`apps/${m[1]}/${m[2]}`);
      })
      .catch(() => {});
    fetchPortfolio()
      .then(({ releases }) => {
        setList(releases);
        if (releases.length === 0) setSample(samplePortfolio(localNoon()));
        const now = localNoon();
        for (const r of releases) {
          fetchForecastDataFor(r.projectKey, r.release.id)
            .then((d) => {
              const forecast = forecastRelease({ ...d, now });
              setLoaded((m) => new Map(m).set(r.projectKey, { ...r, release: d.release, forecast }));
            })
            .catch(() => setFailed((s) => new Set(s).add(r.projectKey)));
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) return <div className="page"><p role="alert">Shipcast couldn't list your projects: {error}</p></div>;
  if (!list) return <div className="page"><p className="muted">Finding releases with due dates…</p></div>;

  const items = sample ?? list.map((r) => loaded.get(r.projectKey)).filter((x): x is PortfolioRelease => !!x);
  const pending = sample ? [] : list.filter((r) => !loaded.has(r.projectKey) && !failed.has(r.projectKey));

  const open = (projectKey: string) => {
    if (sample || !appPath) return;
    void router.navigate(`/jira/software/projects/${projectKey}/${appPath}`);
  };

  return (
    <div className="page portfolio">
      <div className="page-head">
        <h1 className="page-title">Shipcast portfolio</h1>
        <p className="portfolio__intro">
          The next release of each project, on its due date. Lines are storm fronts: a release waiting on another team's ticket.
        </p>
        {!sample && !shouldOfferSample(list.length) && (
          <button type="button" className="link-button link-button--quiet page-head__actions" onClick={() => setSample(samplePortfolio(localNoon()))}>
            See a sample portfolio
          </button>
        )}
      </div>

      {sample && (
        <p className="sample-banner" role="status">
          <span>
            <strong>Sample portfolio.</strong> Four made-up teams, so you can see the map before your projects have releases with due
            dates. Nothing here is from your Jira.
          </span>
          {list.length > 0 && (
            <button type="button" className="button" onClick={() => setSample(null)}>
              Back to my projects
            </button>
          )}
        </p>
      )}
      {!sample && shouldOfferSample(list.length) && (
        <p className="portfolio__few">
          {list.length === 1 ? 'Only one project has an open release with a due date.' : ''} The map is most useful with a few teams.{' '}
          <button type="button" className="link-button link-button--quiet" onClick={() => setSample(samplePortfolio(localNoon()))}>
            Try a sample portfolio
          </button>
        </p>
      )}

      <WeatherMap items={items} pending={pending} onOpen={sample || !appPath ? null : open} />
      {failed.size > 0 && !sample && (
        <p className="muted">Couldn't forecast {[...failed].join(', ')}: you may not have access to all of its tickets.</p>
      )}
      <Legend />
    </div>
  );
}

// ---------- the map ----------

const W = 1100;
const LABEL_W = 150;
const RIGHT = 170;
const TOP = 36;
const ROW = 84;
const DAY = 86_400_000;

const dayNum = (d: DayString) => Date.parse(`${d}T00:00:00Z`) / DAY;
const shortDay = (d: DayString, start: DayString) => formatDay(d, start).replace(/^\w+, /, '');

interface Row {
  key: string;
  name: string;
  item: PortfolioRelease | null;
  pending: boolean;
}

function WeatherMap({ items, pending, onOpen }: { items: PortfolioRelease[]; pending: Listed[]; onOpen: ((key: string) => void) | null }) {
  const today = localNoon().slice(0, 10);
  const links = useMemo(() => portfolioLinks(items), [items]);

  // Rows: releases by due date, then teams that are only on the map because someone waits on them.
  const rows: Row[] = useMemo(() => {
    const r: Row[] = [...items]
      .sort((a, b) => (a.release.releaseDate ?? '').localeCompare(b.release.releaseDate ?? ''))
      .map((i) => ({ key: i.projectKey, name: i.projectName, item: i, pending: false }));
    for (const p of pending) r.push({ key: p.projectKey, name: p.projectName, item: null, pending: true });
    // A team that is only here because someone waits on it goes right under the first release waiting on it.
    for (const l of links) {
      if (r.some((x) => x.key === l.from)) continue;
      const front = items.flatMap((i) => i.forecast.fronts).find((f) => f.projectKey === l.from);
      r.splice(r.findIndex((x) => x.key === l.to) + 1, 0, { key: l.from, name: front?.projectName ?? l.from, item: null, pending: false });
    }
    return r;
  }, [items, pending, links]);

  const ends = items.flatMap((i) => [i.release.releaseDate, i.forecast.p85].filter((d): d is DayString => !!d));
  const last = ends.length ? ends.reduce((a, b) => (a > b ? a : b)) : today;
  const span = Math.max(14, dayNum(last) - dayNum(today) + 3);
  const x = (d: DayString) => LABEL_W + Math.min(1, Math.max(0, (dayNum(d) - dayNum(today)) / span)) * (W - LABEL_W - RIGHT);
  const y = (key: string) => TOP + rows.findIndex((r) => r.key === key) * ROW + ROW / 2;
  const H = TOP + Math.max(1, rows.length) * ROW + 8;

  // Week ticks on Mondays.
  const ticks: DayString[] = [];
  for (let n = dayNum(today) + 1; n <= dayNum(today) + span; n++) {
    const d = new Date(n * DAY);
    if (d.getUTCDay() === 1) ticks.push(d.toISOString().slice(0, 10));
  }

  const summary = items
    .map((i) => `${i.projectName} ${i.release.name}: ${i.forecast.chanceByDue === null ? 'no chance yet' : formatPercent(i.forecast.chanceByDue)}`)
    .join('. ');

  if (rows.length === 0) {
    return <p className="muted">No project you can see has an open release with a due date yet.</p>;
  }

  return (
    <div className="weather-map">
      <svg viewBox={`0 0 ${W} ${H}`} className="weather-map__svg" role="img" aria-label={`Portfolio weather map. ${summary}.`}>
        {rows.map((r, i) => (
          <g key={r.key}>
            <rect className={`weather-map__band${i % 2 ? ' weather-map__band--alt' : ''}`} x={0} y={TOP + i * ROW} width={W} height={ROW} />
            <text className="weather-map__team" x={16} y={TOP + i * ROW + ROW / 2 - 2}>
              {r.name}
            </text>
            <text className="weather-map__team-key" x={16} y={TOP + i * ROW + ROW / 2 + 16}>
              {r.pending ? 'Forecasting…' : r.item ? r.key : `${r.key}, no release on the map`}
            </text>
          </g>
        ))}

        {ticks.map((t) => (
          <g key={t}>
            <line className="weather-map__tick" x1={x(t)} x2={x(t)} y1={TOP} y2={H - 8} />
            {showsTickLabel(x(t), x(today)) && (
              <text className="weather-map__tick-label" x={x(t)} y={TOP - 12}>
                {shortDay(t, today)}
              </text>
            )}
          </g>
        ))}
        <line className="weather-map__today" x1={x(today)} x2={x(today)} y1={TOP - 6} y2={H - 8} />
        <text className="weather-map__today-label" x={x(today)} y={TOP - 12}>
          Today
        </text>

        {items.map((i) =>
          i.forecast.p50 ? (
            <rect
              key={`band-${i.projectKey}`}
              className={`weather-map__likely weather-map__likely--${i.forecast.weather ?? 'none'}`}
              x={x(i.forecast.p50)}
              y={y(i.projectKey) + ROW / 2 - 12}
              width={Math.max(6, x(i.forecast.p85 ?? i.forecast.p50) - x(i.forecast.p50))}
              height={6}
              rx={3}
            />
          ) : null,
        )}

        {links.map((l) => (
          <Front key={`${l.from}-${l.blocker}-${l.to}`} link={l} items={items} x={x} y={y} today={today} />
        ))}

        {items.map((i) => (
          <Release key={i.projectKey} item={i} cx={x(i.release.releaseDate ?? today)} cy={y(i.projectKey)} onOpen={onOpen} />
        ))}
      </svg>
    </div>
  );
}

function Release({ item, cx, cy, onOpen }: { item: PortfolioRelease; cx: number; cy: number; onOpen: ((key: string) => void) | null }) {
  const f = item.forecast;
  const weather = f.remaining === 0 ? 'sunny' : f.weather ?? 'none';
  const pct = f.remaining === 0 ? 'Done' : f.chanceByDue === null ? '—' : `${Math.round(f.chanceByDue * 100)}%`;
  const label = `${item.projectName} ${item.release.name}, due ${item.release.releaseDate ? formatDay(item.release.releaseDate, f.start) : 'without a date'}: ${pct}`;
  const go = () => onOpen?.(item.projectKey);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  };
  return (
    <g
      className={`weather-map__release${onOpen ? ' weather-map__release--link' : ''}`}
      transform={`translate(${cx} ${cy})`}
      {...(onOpen ? { role: 'link', tabIndex: 0, onClick: go, onKeyDown: key, 'aria-label': `${label}. Open its forecast.` } : {})}
    >
      <title>{label}</title>
      <Symbol weather={weather} />
      <text className="weather-map__pct" x={24} y={6}>
        {pct}
      </text>
      <text className="weather-map__name" x={24} y={24}>
        {item.release.name}
        {item.release.releaseDate ? `, ${formatDay(item.release.releaseDate, f.start)}` : ''}
      </text>
    </g>
  );
}

/** Weather symbols, centered on 0,0. */
export function Symbol({ weather }: { weather: string }) {
  if (weather === 'sunny') {
    return (
      <g className="wx wx--sunny">
        {Array.from({ length: 8 }, (_, k) => (
          <line key={k} x1={0} y1={-17} x2={0} y2={-12} transform={`rotate(${k * 45})`} />
        ))}
        <circle r={9.5} />
      </g>
    );
  }
  const cloud = <path d="M-12 8 C-19 8 -20 -1 -14 -3 C-14 -10 -6 -13 -2 -8 C1 -15 12 -14 12 -5 C18 -5 20 3 15 8 Z" />;
  if (weather === 'storm') {
    return (
      <g className="wx wx--storm">
        {cloud}
        <path className="wx__bolt" d="M1 6 L-4 15 L0 15 L-2 22 L5 12 L1 12 L3 6 Z" />
      </g>
    );
  }
  if (weather === 'cloudy') return <g className="wx wx--cloudy">{cloud}</g>;
  return <circle className="wx wx--none" r={9} />;
}

/** A cold front: a line from where the other team likely finishes the ticket to the release waiting on it, triangles along it. */
function Front({
  link,
  items,
  x,
  y,
  today,
}: {
  link: PortfolioLink;
  items: PortfolioRelease[];
  x: (d: DayString) => number;
  y: (key: string) => number;
  today: DayString;
}) {
  const waiting = items.find((i) => i.projectKey === link.to);
  const front = waiting?.forecast.fronts.find((f) => f.key === link.blocker);
  if (!waiting || !front) return null;
  const x1 = x(front.likely ?? today);
  const y1 = y(link.from);
  const x2 = x(waiting.release.releaseDate ?? today);
  const y2 = y(link.to);
  // Stop short of the symbol so the line meets it rather than covering it.
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const ex = x2 - ux * 22;
  const ey = y2 - uy * 22;
  // Triangles on the later-date side of the line, every 36px.
  let nx = -uy;
  let ny = ux;
  if (nx < 0 || (nx === 0 && ny < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const barbs: string[] = [];
  for (let s = 18; s < len - 40; s += 36) {
    const bx = x1 + ux * s;
    const by = y1 + uy * s;
    barbs.push(`M${bx - ux * 7} ${by - uy * 7} L${bx + nx * 9} ${by + ny * 9} L${bx + ux * 7} ${by + uy * 7} Z`);
  }
  const mx = (x1 + ex) / 2;
  const my = (y1 + ey) / 2;
  const text = link.chanceInTime === null ? link.blocker : `${link.blocker}: ${formatPercent(link.chanceInTime)} in time`;
  const late = link.chanceInTime !== null && link.chanceInTime < 0.5;
  return (
    <g className={`weather-map__front${late ? ' weather-map__front--late' : ''}`}>
      <title>{`${waiting.projectName} ${waiting.release.name} is waiting on ${front.projectName}'s ${front.key}, ${front.summary}.`}</title>
      <circle className="weather-map__front-start" cx={x1} cy={y1} r={4} />
      <line x1={x1} y1={y1} x2={ex} y2={ey} />
      {barbs.map((d, k) => (
        <path key={k} d={d} />
      ))}
      <g transform={`translate(${mx + nx * 14} ${my + ny * 14})`}>
        <rect className="weather-map__front-label-bg" x={-4} y={-13} width={text.length * 6.6 + 8} height={18} rx={3} />
        <text className="weather-map__front-label">{text}</text>
      </g>
    </g>
  );
}

function Legend() {
  return (
    <div className="weather-map__legend" aria-hidden="true">
      <span className="weather-map__key">
        <svg viewBox="-20 -20 40 40" width="22" height="22"><Symbol weather="sunny" /></svg> 75% or more
      </span>
      <span className="weather-map__key">
        <svg viewBox="-20 -20 40 40" width="22" height="22"><Symbol weather="cloudy" /></svg> 50 to 74%
      </span>
      <span className="weather-map__key">
        <svg viewBox="-20 -20 40 40" width="22" height="22"><Symbol weather="storm" /></svg> under 50%
      </span>
      <span className="weather-map__key">
        <span className="weather-map__key-band" /> most likely to 85% sure
      </span>
      <span className="weather-map__key">
        <svg viewBox="0 0 40 16" width="40" height="16" className="weather-map__front">
          <line x1={0} y1={6} x2={40} y2={6} />
          <path d="M8 6 L14 14 L20 6 Z" />
          <path d="M24 6 L30 14 L36 6 Z" />
        </svg>
        waiting on another team, from when they likely finish
      </span>
    </div>
  );
}

export default Portfolio;
