// Temporary shell (Tue): proves the resolver reads real Jira data.
// The weather card, curve and what-if replace this on Thursday.
import { useEffect, useMemo, useState } from 'react';
import { forecastRelease } from '@engine/forecast';
import type { ForecastData } from '@engine/types';
import { fetchForecastData, fetchReleases, type ReleasesResponse } from './api';

export default function App() {
  const [releases, setReleases] = useState<ReleasesResponse | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [data, setData] = useState<ForecastData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchReleases()
      .then((r) => {
        setReleases(r);
        setVersionId(r.releases[0]?.id ?? null);
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (!versionId) return;
    setData(null);
    fetchForecastData(versionId)
      .then(setData)
      .catch((e: unknown) => setError(String(e)));
  }, [versionId]);

  const forecast = useMemo(() => (data ? forecastRelease(data) : null), [data]);

  if (error) return <p role="alert">Something went wrong: {error}</p>;
  if (!releases) return <p>Loading releases…</p>;
  if (releases.releases.length === 0) return <p>No open releases in {releases.projectKey}.</p>;

  return (
    <main>
      <h1>Ship Forecast</h1>
      <label>
        Release{' '}
        <select value={versionId ?? ''} onChange={(e) => setVersionId(e.target.value)}>
          {releases.releases.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} {r.releaseDate ? `(due ${r.releaseDate})` : ''}
            </option>
          ))}
        </select>
      </label>
      {!forecast ? (
        <p>Loading release…</p>
      ) : (
        <section>
          <h2>
            {forecast.chanceByDue === null
              ? 'No due date set'
              : `${Math.round(forecast.chanceByDue * 100)}% chance by ${forecast.dueDate} (${forecast.weather})`}
          </h2>
          {forecast.lowConfidence && (
            <p>
              <em>Low confidence: {forecast.assumedPace ? 'no finished work yet, assumed pace' : 'thin history, estimated pace'}.</em>
            </p>
          )}
          <ul>
            <li>
              {forecast.remaining} of {forecast.total} tickets left · about {forecast.throughputPerWeek.toFixed(1)} finished per week
            </li>
            <li>
              50% by {forecast.p50 ?? 'not within a year'} · 85% by {forecast.p85 ?? 'not within a year'} · 95% by{' '}
              {forecast.p95 ?? 'not within a year'}
            </li>
          </ul>
          <h3>Top risks</h3>
          <ol>
            {forecast.risks.slice(0, 3).map((r) => (
              <li key={r.key}>
                <strong>{r.key}</strong> {r.summary}: {r.signals.map((x) => x.text).join('; ')}
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
