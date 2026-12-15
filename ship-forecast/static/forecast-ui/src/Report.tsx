// "Share to Confluence": writes this week's forecast for the release as a new
// Confluence page in a space the person picks. Created as them; Jira is untouched.
import { router } from '@forge/bridge';
import { useEffect, useState } from 'react';
import { createReport, fetchReportSpaces, type ReportSpacesResponse } from './api';

type State =
  | { step: 'closed' }
  | { step: 'loading' }
  | { step: 'pick'; spaces: ReportSpacesResponse['spaces']; spaceId: string }
  | { step: 'unavailable' }
  | { step: 'creating'; spaces: ReportSpacesResponse['spaces']; spaceId: string }
  | { step: 'done'; title: string; url: string }
  | { step: 'error'; message: string };

const SPACE_KEY = 'ship-forecast:report-space';

export function Report({ versionId, releaseName }: { versionId: string; releaseName: string }) {
  const [state, setState] = useState<State>({ step: 'closed' });

  // A different release starts over.
  useEffect(() => setState({ step: 'closed' }), [versionId]);

  const open = () => {
    setState({ step: 'loading' });
    fetchReportSpaces()
      .then((r) => {
        if (!r.available) return setState({ step: 'unavailable' });
        if (r.spaces.length === 0) return setState({ step: 'error', message: 'There are no Confluence spaces you can use on this site.' });
        const remembered = localStorage.getItem(SPACE_KEY);
        const spaceId = r.spaces.some((s) => s.id === remembered) ? remembered! : r.spaces[0].id;
        setState({ step: 'pick', spaces: r.spaces, spaceId });
      })
      .catch((e: unknown) => setState({ step: 'error', message: e instanceof Error ? e.message : String(e) }));
  };

  const create = (spaces: ReportSpacesResponse['spaces'], spaceId: string) => {
    localStorage.setItem(SPACE_KEY, spaceId);
    setState({ step: 'creating', spaces, spaceId });
    createReport(versionId, spaceId)
      .then((page) => setState({ step: 'done', title: page.title, url: page.url }))
      .catch((e: unknown) => setState({ step: 'error', message: e instanceof Error ? e.message : String(e) }));
  };

  if (state.step === 'closed') {
    return (
      <button type="button" className="button" onClick={open}>
        Share to Confluence
      </button>
    );
  }

  return (
    <div className="report" role="group" aria-label="Share the forecast to Confluence">
      {state.step === 'loading' && <span className="report__text">Finding your Confluence spaces…</span>}
      {(state.step === 'pick' || state.step === 'creating') && (
        <>
          <label className="picker">
            <span>Space</span>
            <select
              value={state.spaceId}
              disabled={state.step === 'creating'}
              onChange={(e) => setState({ ...state, spaceId: e.target.value })}
            >
              {state.spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button button--primary"
            disabled={state.step === 'creating'}
            onClick={() => create(state.spaces, state.spaceId)}
          >
            {state.step === 'creating' ? 'Creating page…' : `Create ${releaseName} report`}
          </button>
          {state.step === 'pick' && (
            <button type="button" className="link-button" onClick={() => setState({ step: 'closed' })}>
              Cancel
            </button>
          )}
        </>
      )}
      {state.step === 'unavailable' && (
        <span className="report__text">
          Ship Forecast isn't added to Confluence on this site yet. A site admin can add it (see the install steps), then try again.{' '}
          <button type="button" className="link-button" onClick={() => setState({ step: 'closed' })}>
            Close
          </button>
        </span>
      )}
      {state.step === 'done' && (
        <span className="report__text" role="status">
          Created “{state.title}”.{' '}
          <button type="button" className="link-button" onClick={() => void router.open(state.url)}>
            Open the page
          </button>
        </span>
      )}
      {state.step === 'error' && (
        <span className="report__text report__text--error" role="alert">
          Couldn't create the page: {state.message}{' '}
          <button type="button" className="link-button" onClick={open}>
            Try again
          </button>
        </span>
      )}
    </div>
  );
}
