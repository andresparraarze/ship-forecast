// Storm fronts: release work waiting on another team's ticket, with that team's
// chance of finishing it in time and what the wait costs the release. Each front
// can be told about it: one comment on their ticket, shown first and posted only
// when the person confirms.
import { useState } from 'react';
import { router } from '@forge/bridge';
import { describeFront, describeFrontCost, describeFrontNotice } from '@engine/narrate';
import type { Forecast } from '@engine/forecast';
import type { Front } from '@engine/fronts';
import { notifyBlocker, previewNotice } from './api';

interface Props {
  forecast: Forecast;
  releaseName: string;
  versionId: string | null;
  /** Set for the sample team: the comment is shown but never posted. */
  sample: { projectName: string } | null;
}

export function Fronts({ forecast, releaseName, versionId, sample }: Props) {
  if (forecast.fronts.length === 0) return null;
  const teams = [...new Set(forecast.fronts.map((f) => f.projectName))];
  const cost = describeFrontCost(forecast, releaseName);
  return (
    <section className="fronts" aria-labelledby="fronts-title">
      <FrontLine />
      <div className="fronts__body">
        <h2 className="fronts__title" id="fronts-title">
          Storm front from {teams.length === 1 ? teams[0] : teams.slice(0, -1).join(', ') + ' and ' + teams[teams.length - 1]}
        </h2>
        {forecast.fronts.map((f) => (
          <p key={f.key} className="fronts__text">
            {describeFront(f, forecast.start)}
          </p>
        ))}
        {cost && <p className="fronts__cost">{cost}</p>}
        {forecast.fronts.map((f) => (
          <Tell key={f.key} front={f} forecast={forecast} releaseName={releaseName} versionId={versionId} sample={sample} />
        ))}
      </div>
    </section>
  );
}

type State =
  | { step: 'idle' }
  | { step: 'loading' }
  | { step: 'preview'; text: string }
  | { step: 'posting'; text: string }
  | { step: 'posted'; url: string | null }
  | { step: 'error'; message: string };

function Tell({ front, forecast, releaseName, versionId, sample }: { front: Front } & Omit<Props, 'forecast'> & { forecast: Forecast }) {
  const [state, setState] = useState<State>({ step: 'idle' });

  const open = async () => {
    if (sample) {
      setState({ step: 'preview', text: describeFrontNotice(forecast, front, { projectName: sample.projectName, releaseName, pageUrl: null }) });
      return;
    }
    if (!versionId) return;
    setState({ step: 'loading' });
    try {
      const p = await previewNotice(versionId, front.key);
      setState(p.ok ? { step: 'preview', text: p.text } : { step: 'error', message: p.message });
    } catch (e) {
      setState({ step: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const post = async (text: string) => {
    if (sample || !versionId) return;
    setState({ step: 'posting', text });
    try {
      const r = await notifyBlocker(versionId, front.key);
      setState(r.ok ? { step: 'posted', url: r.url } : { step: 'error', message: r.message });
    } catch (e) {
      setState({ step: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  if (state.step === 'idle' || state.step === 'loading') {
    return (
      <button type="button" className="button fronts__tell" onClick={open} disabled={state.step === 'loading'}>
        {state.step === 'loading' ? 'Writing the comment…' : forecast.fronts.length === 1 ? `Tell ${front.projectName}` : `Tell ${front.projectName} about ${front.key}`}
      </button>
    );
  }
  if (state.step === 'posted') {
    return (
      <p className="fronts__posted" role="status">
        Posted on{' '}
        {state.url ? (
          <a href={state.url} onClick={(e) => { e.preventDefault(); void router.open(state.url!); }}>
            {front.key}
          </a>
        ) : (
          front.key
        )}
        .
      </p>
    );
  }
  if (state.step === 'error') {
    return (
      <p className="fronts__posted" role="alert">
        {state.message}{' '}
        <button type="button" className="link-button link-button--quiet" onClick={() => setState({ step: 'idle' })}>
          Close
        </button>
      </p>
    );
  }
  return (
    <div className="notice">
      <p className="notice__label">Comment on {front.key}, posted as you:</p>
      <blockquote className="notice__text">{state.text}</blockquote>
      <div className="notice__actions">
        <button
          type="button"
          className="button button--primary"
          onClick={() => post(state.text)}
          disabled={!!sample || state.step === 'posting'}
        >
          {state.step === 'posting' ? 'Posting…' : sample ? 'Post comment' : `Post comment on ${front.key}`}
        </button>
        <button type="button" className="button" onClick={() => setState({ step: 'idle' })} disabled={state.step === 'posting'}>
          Cancel
        </button>
        {sample && <span className="notice__note">Sample team: nothing is posted.</span>}
      </div>
    </div>
  );
}

/** The weather-map symbol for a front: a line with triangles on the side it moves toward. */
function FrontLine() {
  return (
    <svg className="fronts__line" viewBox="0 0 16 64" aria-hidden="true">
      <path className="fronts__stroke" d="M4 0 V64" />
      {[4, 24, 44].map((y) => (
        <path key={y} className="fronts__barb" d={`M4 ${y} L13 ${y + 7} L4 ${y + 14} Z`} />
      ))}
    </svg>
  );
}
