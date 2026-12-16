// The team's days off (holidays). The forecast skips them; they are kept in a Jira
// project property, so they apply to everyone's forecast of this project.
import { useState } from 'react';
import { formatDay } from '@engine/narrate';
import { saveDaysOff } from './api';

interface Props {
  days: string[];
  /** The forecast's first day: days before it aren't listed (they no longer matter). */
  start: string;
  onSaved: (days: string[]) => void;
}

export function DaysOff({ days, start, onSaved }: Props) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upcoming = days.filter((d) => d >= start);

  const save = async (next: string[]) => {
    setSaving(true);
    setError(null);
    try {
      const res = await saveDaysOff(next);
      if (res.ok) onSaved(res.days);
      else setError(res.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const list = upcoming.map((d) => formatDay(d, start));
  const summary =
    list.length === 0
      ? 'No days off coming up.'
      : `Skips ${list.length === 1 ? 'a day off' : `${list.length} days off`}: ${list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`}.`;

  if (!editing) {
    return (
      <p className="days-off">
        {summary}{' '}
        <button type="button" className="link-button link-button--quiet" onClick={() => setEditing(true)}>
          {upcoming.length === 0 ? 'Add days off' : 'Change'}
        </button>
      </p>
    );
  }

  return (
    <div className="days-off days-off--editing">
      <p className="days-off__intro">Days the team won't work, like holidays. Shipcast skips them for everyone who opens this project.</p>
      {upcoming.length > 0 && (
        <ul className="days-off__list">
          {upcoming.map((d) => (
            <li key={d}>
              {formatDay(d, start)}
              <button
                type="button"
                className="days-off__remove"
                aria-label={`Remove ${formatDay(d, start)}`}
                disabled={saving}
                onClick={() => save(days.filter((x) => x !== d))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="days-off__add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!adding || days.includes(adding)) return;
          void save([...days, adding]).then(() => setAdding(''));
        }}
      >
        <label>
          <span className="visually-hidden">Day off</span>
          <input type="date" value={adding} min={start} onChange={(e) => setAdding(e.target.value)} />
        </label>
        <button type="submit" className="button" disabled={!adding || saving}>
          Add day off
        </button>
        <button type="button" className="link-button link-button--quiet" onClick={() => setEditing(false)}>
          Done
        </button>
      </form>
      {error && (
        <p className="days-off__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
