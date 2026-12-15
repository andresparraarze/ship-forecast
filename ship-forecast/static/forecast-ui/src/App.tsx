// Temporary shell (Tue): proves the resolver reads real Jira data.
// The weather card, curve and what-if replace this on Thursday.
import { useEffect, useState } from 'react';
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
      {!data ? (
        <p>Loading release…</p>
      ) : (
        <ul>
          <li>Tickets in release: {data.issues.length}</li>
          <li>Still open: {data.issues.filter((i) => i.statusCategory !== 'done').length}</li>
          <li>Tickets finished in the last {data.historyDays} days: {data.historyResolved.length}</li>
          <li>Blocked: {data.issues.filter((i) => i.blockedBy.some((b) => !b.done)).length}</li>
        </ul>
      )}
    </main>
  );
}
