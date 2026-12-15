// Ship Forecast project page: pick a release, see its weather, cut scope to see what changes.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { forecastRelease } from '@engine/forecast';
import { describeForecast, formatDay, formatPercent } from '@engine/narrate';
import type { ForecastData } from '@engine/types';
import { fetchForecastData, fetchReleases, type ReleasesResponse } from './api';
import { ChanceCurve } from './ChanceCurve';
import { Scope } from './Scope';
import { Sky } from './Sky';

export default function App() {
  const [releases, setReleases] = useState<ReleasesResponse | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [data, setData] = useState<ForecastData | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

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
    if (!versionId) return;
    setData(null);
    setExcluded([]);
    fetchForecastData(versionId)
      .then(setData)
      .catch((e: unknown) => setError(messageOf(e)));
  }, [versionId]);

  // Forecast from the viewer's own calendar day (the server runs in UTC, which is
  // already "tomorrow" on a North American evening).
  const local = useMemo(() => (data ? { ...data, now: localNoon() } : null), [data]);
  const baseline = useMemo(() => (local ? forecastRelease(local) : null), [local]);
  const forecast = useMemo(
    () => (local && excluded.length > 0 ? forecastRelease(local, { excludeKeys: excluded }) : baseline),
    [local, excluded, baseline],
  );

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
  if (releases.releases.length === 0) {
    return (
      <main className="page">
        <h1 className="page-title">Ship Forecast</h1>
        <p className="message">
          {releases.projectKey} has no unreleased versions. Create a release with a due date under <strong>Releases</strong>, add
          tickets to it, and its forecast shows up here.
        </p>
      </main>
    );
  }

  const release = data?.release ?? releases.releases.find((r) => r.id === versionId)!;
  const text = forecast && data ? describeForecast(forecast, release.name) : null;

  return (
    <main className="page">
      <header className="page-head">
        <h1 className="page-title">Ship Forecast</h1>
        <label className="picker">
          <span>Release</span>
          <select value={versionId ?? ''} onChange={(e) => setVersionId(e.target.value)}>
            {releases.releases.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.releaseDate ? `, due ${formatDay(r.releaseDate)}` : ', no due date'}
              </option>
            ))}
          </select>
        </label>
      </header>

      {!data || !forecast || !baseline || !text ? (
        <Loading text={`Reading ${release.name} and 12 weeks of finished work…`} inline />
      ) : (
        <>
          {text.confidence && <p className="message message--warning">{text.confidence}</p>}
          <Sky forecast={forecast} releaseName={release.name} />
          {excluded.length > 0 && baseline.chanceByDue !== null && forecast.chanceByDue !== null && (
            <p className="whatif">
              Leaving out {excluded.length} ticket{excluded.length === 1 ? '' : 's'} moves the chance from{' '}
              {formatPercent(baseline.chanceByDue)} to {formatPercent(forecast.chanceByDue)}. This is a what-if: nothing has
              changed in Jira.
            </p>
          )}
          <div className="grid">
            <div className="grid__main">
              <ChanceCurve forecast={forecast} baseline={excluded.length > 0 ? baseline : null} />
              <p className="method">
                {forecast.method === 'history'
                  ? `Based on ${data.historyResolved.length} tickets this project finished in the last 12 weeks (about ${forecast.throughputPerWeek.toFixed(1)} a week), replayed in ${forecast.runs.toLocaleString('en-US')} simulated futures.`
                  : `Estimated from a pace of about ${forecast.throughputPerWeek.toFixed(1)} tickets a week, replayed in ${forecast.runs.toLocaleString('en-US')} simulated futures.`}
              </p>
            </div>
            <Scope
              issues={data.issues}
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

/** Today's local calendar day, as noon UTC, so the engine's UTC day matches the viewer's. */
function localNoon(): string {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${day}T12:00:00.000Z`;
}

function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
