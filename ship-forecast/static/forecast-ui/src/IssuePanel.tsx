// Shipcast inside a Jira ticket: how this ticket's release looks, and what
// the release would look like without it.
import { useEffect, useMemo, useState } from 'react';
import { forecastRelease } from '@engine/forecast';
import { describeFront, describeFrontCost, describeImpact, formatDay, formatPercent } from '@engine/narrate';
import { fetchIssueImpact, type IssueImpactResponse } from './api';
import { localNoon } from './time';

export function IssuePanel() {
  const [res, setRes] = useState<IssueImpactResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchIssueImpact()
      .then(setRes)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const view = useMemo(() => {
    if (!res?.data) return null;
    const data = { ...res.data, now: localNoon() };
    const issue = data.issues.find((i) => i.key === res.issueKey);
    const before = forecastRelease(data);
    const after = issue && issue.statusCategory !== 'done' ? forecastRelease(data, { excludeKeys: [res.issueKey] }) : null;
    const waiting = data.issues
      .filter((i) => i.statusCategory !== 'done' && i.blockedBy.some((b) => b.key === res.issueKey && !b.done))
      .map((i) => i.key);
    const risk = before.risks.find((r) => r.key === res.issueKey);
    // This ticket is another team's work that the release waits on: say how likely it is in time.
    const front = before.fronts.find((f) => f.key === res.issueKey) ?? null;
    return { data, before, after, waiting, risk, front };
  }, [res]);

  if (error) return <p className="panel-message message--error">Couldn't load the forecast: {error}</p>;
  if (!res) return <p className="loading panel-message">Reading the release…</p>;
  if (!view) return <p className="panel-message">This ticket isn't in an open release, so there's nothing to forecast.</p>;

  const { data, before, after, waiting, risk, front } = view;
  const release = data.release;
  return (
    <section className={`impact impact--${before.weather ?? 'none'}`}>
      <div className="impact__head">
        <span className="impact__pct">
          {before.chanceByDue !== null ? formatPercent(before.chanceByDue) : before.p50 ? formatDay(before.p50, before.start) : '—'}
        </span>
        <span className="impact__release">
          {release.name}
          {release.releaseDate ? `, due ${formatDay(release.releaseDate, before.start)}` : ', no due date'}
        </span>
      </div>
      <p className="impact__text">{describeImpact(res.issueKey, data.issues, before, after, release.name, waiting)}</p>
      {front && (
        <p className="impact__text">
          {describeFront(front, before.start)} {describeFrontCost(before, release.name) ?? ''}
        </p>
      )}
      {risk && (
        <ul className="impact__reasons">
          {risk.signals.map((s) => (
            <li key={s.code}>{s.text}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
