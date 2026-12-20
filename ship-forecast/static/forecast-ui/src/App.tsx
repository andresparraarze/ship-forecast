// Shipcast project page: pick a release, see its weather, cut scope to see what changes.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { planScopeCut } from '@engine/cut';
import { forecastRelease } from '@engine/forecast';
import { describeChange, describeForecast, describeWhatIf, formatDay, formatPercent } from '@engine/narrate';
import type { ForecastData } from '@engine/types';
import { changeSince } from '@engine/warning';
import { fetchForecastData, fetchReleases, type ReleasesResponse } from './api';
import { ChanceCurve } from './ChanceCurve';
import { Cone } from './Cone';
import { DaysOff } from './DaysOff';
import { Fronts } from './Fronts';
import { Scope } from './Scope';
import { Sky } from './Sky';
import { Report } from './Report';
import { sampleTeam, type SampleTeam } from './sample';
import { localNoon } from './time';
import { useTimelapse } from './Timelapse';
import { TrackRecord } from './TrackRecord';

/** How often the page quietly re-reads Jira while it is on screen. */
const REFRESH_MS = 20_000;

export default function App() {
  const [releases, setReleases] = useState<ReleasesResponse | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [data, setData] = useState<ForecastData | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The sample team: made-up history for trying Shipcast on a site that has none yet.
  const [sample, setSample] = useState<SampleTeam | null>(null);
  const trySample = useCallback(() => {
    setExcluded([]);
    setSample(sampleTeam(localNoon()));
  }, []);
  const leaveSample = useCallback(() => {
    setExcluded([]);
    setSample(null);
  }, []);

  useEffect(() => {
    fetchReleases()
      .then((r) => {
        setReleases(r);
        // Default to the soonest release that has a due date.
        setVersionId((r.releases.find((x) => x.releaseDate) ?? r.releases[0])?.id ?? null);
      })
      .catch((e: unknown) => setError(messageOf(e)));
  }, []);

  useEffect(() => {
    if (!versionId || sample) return;
    setData(null);
    setExcluded([]);
    fetchForecastData(versionId)
      .then(setData)
      .catch((e: unknown) => setError(messageOf(e)));
  }, [versionId, sample]);

  // Keep the forecast live: when someone (or Rovo, or Claude over MCP) changes the
  // release in Jira, the sky updates on its own. Quiet: no loading state, and a
  // failed refresh just waits for the next one.
  const refreshing = useRef(false);
  useEffect(() => {
    if (!versionId || sample) return;
    const refresh = () => {
      if (refreshing.current || document.visibilityState !== 'visible') return;
      refreshing.current = true;
      fetchForecastData(versionId)
        .then((d) => {
          if (d.release.id !== versionId) return;
          setData(d);
          // A ticket that left the release (or finished) can't stay in the what-if.
          const open = new Set(d.issues.filter((i) => i.statusCategory !== 'done').map((i) => i.key));
          setExcluded((x) => (x.every((k) => open.has(k)) ? x : x.filter((k) => open.has(k))));
        })
        .catch(() => {})
        .finally(() => {
          refreshing.current = false;
        });
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [versionId, sample]);

  // Forecast from the viewer's own calendar day (the server runs in UTC, which is
  // already "tomorrow" on a North American evening).
  const shown = sample ? sample.data : data;
  const local = useMemo(() => (shown ? { ...shown, now: localNoon() } : null), [shown]);
  const baseline = useMemo(() => (local ? forecastRelease(local) : null), [local]);
  const forecast = useMemo(
    () => (local && excluded.length > 0 ? forecastRelease(local, { excludeKeys: excluded }) : baseline),
    [local, excluded, baseline],
  );

  // Storm warning: the chance now against the forecast rebuilt as it stood a week ago.
  const change = useMemo(() => (local && baseline ? changeSince(local, baseline) : null), [local, baseline]);

  // "Make it safe": the fewest tickets whose removal turns the forecast sunny.
  const plan = useMemo(
    () => (local && baseline && baseline.chanceByDue !== null && baseline.weather !== 'sunny' ? planScopeCut(local) : null),
    [local, baseline],
  );

  // "How we got here": the forecast replayed from the release's start.
  const timelapse = useTimelapse({ data: local, versionId, sample: !!sample, enabled: excluded.length === 0, onSample: trySample });

  const exclude = useCallback((key: string) => setExcluded((x) => (x.includes(key) ? x : [...x, key])), []);
  const restore = useCallback((key: string) => setExcluded((x) => x.filter((k) => k !== key)), []);

  if (error) {
    return (
      <main className="page">
        <p className="message message--error" role="alert">
          Couldn't load the forecast: {error}. Reload the page to try again.
        </p>
      </main>
    );
  }
  if (!releases) return <Loading text="Finding this project's releases…" />;
  if (releases.releases.length === 0 && !sample) {
    return (
      <main className="page">
        <h1 className="page-title">Shipcast</h1>
        <div className="message">
          <p>{releases.projectKey} has no releases to forecast yet. To make one:</p>
          <ol className="steps">
            <li>
              In this space's tab bar, click <strong>+</strong>, then <strong>Releases</strong>, then <strong>Add to navigation</strong>{' '}
              (skip this if you already have a Releases tab).
            </li>
            <li>On the Releases tab, create a release and give it a due date.</li>
            <li>Set that release as the <strong>Fix versions</strong> of the tickets it should ship.</li>
          </ol>
          <p>Come back to this tab and the forecast will be here.</p>
          <p>
            Or{' '}
            <button type="button" className="link-button link-button--inline" onClick={trySample}>
              try Shipcast with a sample team
            </button>{' '}
            to see what it does with a few months of history.
          </p>
        </div>
      </main>
    );
  }

  const release = shown?.release ?? releases.releases.find((r) => r.id === versionId)!;
  const text = forecast && shown ? describeForecast(forecast, release.name) : null;
  const pickable = sample ? [sample.data.release] : releases.releases;

  return (
    <main className="page">
      {sample && (
        <p className="sample-banner" role="status">
          <span>
            <strong>Sample team.</strong> Made-up tickets with months of history, so you can see what Shipcast does once a
            team has finished some work. Nothing here is from your Jira, and nothing is saved.
          </span>
          <button type="button" className="button" onClick={leaveSample}>
            Back to {releases.projectKey}
          </button>
        </p>
      )}
      <header className="page-head">
        <h1 className="page-title">Shipcast</h1>
        <label className="picker">
          <span>Release</span>
          <select value={sample ? sample.data.release.id : (versionId ?? '')} onChange={(e) => setVersionId(e.target.value)}>
            {pickable.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.releaseDate ? `, due ${formatDay(r.releaseDate, localNoon().slice(0, 10))}` : ', no due date'}
              </option>
            ))}
          </select>
        </label>
        {versionId && !sample && (
          <div className="page-head__actions">
            <Report versionId={versionId} releaseName={release.name} />
          </div>
        )}
      </header>

      {!shown || !forecast || !baseline || !text ? (
        <Loading text={`Reading ${release.name} and 12 weeks of finished work…`} inline />
      ) : (
        <>
          {text.confidence && (
            <p className="message message--warning">
              {text.confidence}{' '}
              <button type="button" className="link-button link-button--inline" onClick={trySample}>
                See it with a sample team
              </button>
            </p>
          )}
          <Sky forecast={forecast} releaseName={release.name} issues={shown.issues} replay={timelapse.frame} actions={timelapse.button} />
          {timelapse.panel}
          {/* The warning describes the real forecast, so it steps aside while a what-if is shown. */}
          {excluded.length > 0 ? null : change?.warning ? (
            <p className="change change--warning" role="status">
              <svg className="change__bolt" viewBox="0 0 16 24" aria-hidden="true">
                <path d="M10 0 L1 14 H7 L5 24 L15 9 H9 Z" />
              </svg>
              <span>{describeChange(change, release.name)}</span>
            </p>
          ) : (
            change && <p className="change">{describeChange(change, release.name)}</p>
          )}
          <Fronts
            forecast={forecast}
            releaseName={release.name}
            versionId={versionId}
            sample={sample ? { projectName: 'Checkout' } : null}
          />
          {excluded.length > 0 ? (
            <p className="whatif">
              {describeWhatIf(baseline, forecast, excluded.length)} This is a what-if: nothing has changed in Jira.
            </p>
          ) : (
            plan?.status === 'found' &&
            plan.after?.chanceByDue != null && (
              <p className="whatif whatif--suggest">
                Leaving out {listKeys(plan.keys)} would make it sunny: {formatPercent(plan.after.chanceByDue)}.{' '}
                <button type="button" className="link-button link-button--inline" onClick={() => setExcluded(plan.keys)}>
                  Try it
                </button>
              </p>
            )
          )}
          <div className="grid">
            <div className="grid__main">
              <ChanceCurve forecast={forecast} baseline={excluded.length > 0 ? baseline : null} />
              <p className="method">
                {forecast.method === 'history'
                  ? `Based on ${shown.historyResolved.length} tickets this project finished in the last ${weeksOf(forecast.historyDaysUsed)} (about ${forecast.throughputPerWeek.toFixed(1)} a week), replayed in ${forecast.runs.toLocaleString('en-US')} simulated futures.`
                  : `Estimated from a pace of about ${forecast.throughputPerWeek.toFixed(1)} tickets a week, replayed in ${forecast.runs.toLocaleString('en-US')} simulated futures.`}
              </p>
              {!sample && (
                <DaysOff days={forecast.daysOff} start={forecast.start} onSaved={(daysOff) => setData((d) => d && { ...d, daysOff })} />
              )}
              <Cone forecast={forecast} />
              <TrackRecord sample={sample?.trackRecord} />
            </div>
            <Scope
              linked={!sample}
              issues={shown.issues}
              risks={forecast.risks}
              excluded={excluded}
              doneCount={forecast.done}
              onExclude={exclude}
              onRestore={restore}
              onRestoreAll={() => setExcluded([])}
            />
          </div>
        </>
      )}
    </main>
  );
}

function Loading({ text, inline = false }: { text: string; inline?: boolean }) {
  const body = (
    <p className="loading" role="status">
      <span className="loading__cloud" aria-hidden="true" />
      {text}
    </p>
  );
  return inline ? body : <main className="page">{body}</main>;
}

function weeksOf(days: number): string {
  const weeks = Math.round(days / 7);
  return weeks <= 1 ? 'week' : `${weeks} weeks`;
}

function listKeys(keys: string[]): string {
  return keys.length <= 1 ? keys.join('') : `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
}

function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
