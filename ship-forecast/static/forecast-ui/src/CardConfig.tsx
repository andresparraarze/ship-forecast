// Settings for the forecast card: pick a project and release, or the sample team.
import { useEffect, useState } from 'react';
import { formatDay } from '@engine/narrate';
import type { ReleaseInfo } from '@engine/types';
import { fetchPortfolio, fetchReleasesFor } from './api';
import type { CardSetting } from './Card';

export function CardConfig({ initial, onSave }: { initial: CardSetting | null; onSave: (s: CardSetting) => Promise<void> | void }) {
  const [projects, setProjects] = useState<{ key: string; name: string }[] | null>(null);
  const [projectKey, setProjectKey] = useState(initial && 'projectKey' in initial ? initial.projectKey : '');
  const [releases, setReleases] = useState<ReleaseInfo[] | null>(null);
  const [versionId, setVersionId] = useState(initial && 'versionId' in initial ? initial.versionId : '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchPortfolio()
      .then(({ releases: r }) => {
        const list = r.map((x) => ({ key: x.projectKey, name: x.projectName }));
        setProjects(list);
        if (!projectKey && list[0]) setProjectKey(list[0].key);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!projectKey) return;
    setReleases(null);
    fetchReleasesFor(projectKey)
      .then(({ releases: r }) => {
        setReleases(r);
        setVersionId((v) => (r.some((x) => x.id === v) ? v : (r.find((x) => x.releaseDate)?.id ?? r[0]?.id ?? '')));
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [projectKey]);

  const save = async (s: CardSetting) => {
    setSaving(true);
    try {
      await onSave(s);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="card-config"
      onSubmit={(e) => {
        e.preventDefault();
        if (projectKey && versionId) void save({ projectKey, versionId });
      }}
    >
      {error && <p role="alert">Shipcast couldn't load your projects: {error}</p>}
      <label className="card-config__field">
        <span>Project</span>
        <select value={projectKey} onChange={(e) => setProjectKey(e.target.value)} disabled={!projects}>
          {!projects && <option>Loading…</option>}
          {projects?.length === 0 && <option value="">No project has a release with a due date</option>}
          {projects?.map((p) => (
            <option key={p.key} value={p.key}>
              {p.name} ({p.key})
            </option>
          ))}
        </select>
      </label>
      <label className="card-config__field">
        <span>Release</span>
        <select value={versionId} onChange={(e) => setVersionId(e.target.value)} disabled={!releases}>
          {!releases && <option>Loading…</option>}
          {releases?.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
              {r.releaseDate ? `, due ${formatDay(r.releaseDate)}` : ', no due date'}
            </option>
          ))}
        </select>
      </label>
      <div className="card-config__actions">
        <button type="submit" className="button button--primary" disabled={!projectKey || !versionId || saving}>
          Save
        </button>
        <button type="button" className="link-button link-button--quiet" onClick={() => save({ sample: true })} disabled={saving}>
          Show the sample team instead
        </button>
      </div>
    </form>
  );
}
