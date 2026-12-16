// The forecast card for Jira dashboards (gadget) and Confluence pages (macro):
// the chance, the due date, the most likely day and the one thing most worth knowing.
import { useEffect, useMemo, useState } from 'react';
import { router } from '@forge/bridge';
import { forecastRelease } from '@engine/forecast';
import { describeFront, describeLikely, formatDay } from '@engine/narrate';
import type { ForecastData } from '@engine/types';
import { fetchForecastDataFor } from './api';
import { Symbol } from './Portfolio';
import { sampleTeam } from './sample';
import { localNoon } from './time';

/** What a gadget or macro saves: a release, or the sample team. */
export type CardSetting = { projectKey: string; versionId: string } | { sample: true };

export function isCardSetting(x: unknown): x is CardSetting {
  const o = x as Record<string, unknown> | null | undefined;
  return !!o && (o.sample === true || (typeof o.projectKey === 'string' && typeof o.versionId === 'string'));
}

/** Loads the setting's release (or builds the sample) and shows the card. `appUrl` has a {KEY} placeholder for the project. */
export function CardHost({ setting, appUrl, where }: { setting: CardSetting | null; appUrl: string | null; where: 'gadget' | 'macro' }) {
  const [data, setData] = useState<ForecastData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sample, setSample] = useState(false);
  const active: CardSetting | null = sample ? { sample: true } : setting;

  useEffect(() => {
    setData(null);
    setError(null);
    if (!active) return;
    if ('sample' in active) {
      setData(sampleTeam(localNoon()).data);
      return;
    }
    fetchForecastDataFor(active.projectKey, active.versionId)
      .then((d) => setData({ ...d, now: localNoon() }))
      .catch(() =>
        setError(where === 'macro' ? "Shipcast can't reach Jira from here." : "Shipcast couldn't read this release. You may not have access to it."),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(active)]);

  if (!active) {
    return (
      <div className="card card--empty">
        <p className="card__empty">
          Pick a project and release in this {where === 'gadget' ? "gadget's settings" : "macro's settings"} to show its forecast.
        </p>
        <button type="button" className="button" onClick={() => setSample(true)}>
          Show the sample team
        </button>
      </div>
    );
  }
  const projectKey = 'sample' in active ? null : active.projectKey;
  const open = projectKey && appUrl ? () => void router.navigate(appUrl.replace('{KEY}', encodeURIComponent(projectKey))) : null;
  if (error) {
    return (
      <div className="card card--empty">
        <p className="card__empty">{error}</p>
        {open && (
          <button type="button" className="link-button link-button--quiet" onClick={open}>
            Open the forecast in Jira
          </button>
        )}
      </div>
    );
  }
  if (!data) return <div className="card card--empty"><p className="card__empty">Forecasting…</p></div>;
  return <Card data={data} sample={'sample' in active} onOpen={open} />;
}

export function Card({ data, sample, onOpen }: { data: ForecastData; sample: boolean; onOpen: (() => void) | null }) {
  const f = useMemo(() => forecastRelease(data), [data]);
  const done = f.remaining === 0;
  const weather = done ? 'sunny' : f.weather ?? 'none';
  const name = data.release.name;
  const top = f.fronts[0] ? describeFront(f.fronts[0], f.start) : f.risks[0] ? `${f.risks[0].key}: ${f.risks[0].signals[0].text}` : null;
  return (
    <section className={`card card--${weather}`} aria-label={`Shipcast forecast for ${name}`}>
      <div className="card__head">
        <svg viewBox="-20 -24 40 48" width="44" height="52" aria-hidden="true">
          <Symbol weather={weather} />
        </svg>
        <div>
          <p className="card__pct">{done ? 'Done' : f.chanceByDue === null ? formatDay(f.p50 ?? f.start, f.start) : `${Math.round(f.chanceByDue * 100)}%`}</p>
          <p className="card__line">
            {done
              ? `Every ticket in ${name} is finished.`
              : f.chanceByDue === null || !f.dueDate
                ? `is when ${name} is most likely done.`
                : <>chance {name} ships by <strong>{formatDay(f.dueDate, f.start)}</strong></>}
          </p>
        </div>
      </div>
      {!done && <p className="card__sub">{describeLikely(f)}</p>}
      {!done && f.lowConfidence && <p className="card__sub">Low confidence: little finished work to learn the pace from yet.</p>}
      {!done && top && <p className="card__top">{top}</p>}
      <p className="card__foot">
        {sample ? (
          <span>Sample team: made-up tickets, nothing from your Jira.</span>
        ) : onOpen ? (
          <button type="button" className="link-button link-button--quiet" onClick={onOpen}>
            Open in Shipcast
          </button>
        ) : null}
      </p>
    </section>
  );
}
