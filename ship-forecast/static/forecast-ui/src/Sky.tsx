// The forecast's hero: a sky whose weather and number change with the chance of shipping.
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import type { Forecast } from '@engine/forecast';
import { describeLikely, formatDay } from '@engine/narrate';
import { stormModel } from '@engine/storm';
import type { Frame } from '@engine/timelapse';
import type { IssueSnapshot } from '@engine/types';
import { stormSky } from './stormSky';
import { useAnimatedNumber } from './useAnimatedNumber';

// three.js is large, so the 3D storm loads only when someone switches to it.
const Storm3D = lazy(() => import('./Storm3D'));
const PREF_KEY = 'ship-forecast:3d-storm';

interface Props {
  forecast: Forecast;
  releaseName: string;
  issues: IssueSnapshot[];
  /** A replayed day ("How we got here") to show instead of today's forecast. */
  replay?: Frame | null;
  /** Extra buttons for the sky's corner. */
  actions?: ReactNode;
}

export function Sky({ forecast, releaseName, issues, replay = null, actions }: Props) {
  const [threeD, setThreeD] = useState(() => localStorage.getItem(PREF_KEY) === 'on');
  const [unavailable, setUnavailable] = useState(false);
  const show3D = threeD && !unavailable && !replay;
  const model = useMemo(() => (show3D ? stormModel(issues, forecast) : null), [show3D, issues, forecast]);
  const toggle = () => {
    localStorage.setItem(PREF_KEY, threeD ? 'off' : 'on');
    setThreeD(!threeD);
  };
  const weather = replay ? replay.weather : forecast.remaining === 0 ? 'sunny' : forecast.weather ?? 'none';
  const chance = replay ? replay.chance : forecast.remaining === 0 ? 1 : forecast.chanceByDue;
  const shown = useAnimatedNumber(chance === null ? 0 : chance * 100);
  const pct = chance === null ? null : chance <= 0 ? 0 : chance >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(shown)));

  return (
    <section
      className={`sky sky--${weather}${show3D ? ' sky--3d' : ''}${replay ? ' sky--replay' : ''}`}
      style={model ? { backgroundColor: stormSky(model.darkness) } : undefined}
      aria-live="polite"
    >
      <div className="sky__bg sky__bg--sunny" />
      <div className="sky__bg sky__bg--cloudy" />
      <div className="sky__bg sky__bg--storm" />
      <div className="sky__bg sky__bg--none" />

      {model && (
        <Suspense fallback={null}>
          <Storm3D model={model} onUnavailable={() => setUnavailable(true)} />
        </Suspense>
      )}
      <div className="sky__actions">
        {actions}
        <button type="button" className="sky__toggle" aria-pressed={threeD} onClick={toggle} disabled={unavailable || !!replay}>
          {unavailable ? '3D not available on this computer' : show3D ? 'Flat sky' : '3D storm'}
        </button>
      </div>

      <div className="sky__art" aria-hidden="true">
        <div className="sun">
          <div className="sun__rays" />
          <div className="sun__disc" />
        </div>
        <Cloud className="cloud cloud--back" />
        <Cloud className="cloud cloud--front" />
        <div className="rain">
          {Array.from({ length: 22 }, (_, i) => (
            <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 0.13) % 1}s` }} />
          ))}
        </div>
        <svg className="bolt" viewBox="0 0 40 80">
          <path d="M24 0 L6 44 L19 44 L12 80 L34 30 L21 30 L30 0 Z" />
        </svg>
      </div>

      <div className="sky__reading">
        {replay && forecast.dueDate ? (
          <>
            <p className="sky__pct">
              {pct}
              <span className="sky__pct-sign">%</span>
            </p>
            <p className="sky__line">
              chance {releaseName} ships by <strong>{formatDay(forecast.dueDate, forecast.start)}</strong>
            </p>
            <p className="sky__sub">As it looked on {formatDay(replay.day, forecast.start)}.</p>
          </>
        ) : forecast.remaining === 0 ? (
          <>
            <p className="sky__pct">Done</p>
            <p className="sky__line">Every ticket in {releaseName} is finished.</p>
          </>
        ) : pct === null || !forecast.dueDate ? (
          <>
            <p className="sky__pct sky__pct--date">{forecast.p50 ? formatDay(forecast.p50, forecast.start) : 'Over a year'}</p>
            <p className="sky__line">is when {releaseName} is most likely done. Add a due date to see the chance of making it.</p>
          </>
        ) : (
          <>
            <p className="sky__pct">
              {pct}
              <span className="sky__pct-sign">%</span>
            </p>
            <p className="sky__line">
              chance {releaseName} ships by <strong>{formatDay(forecast.dueDate, forecast.start)}</strong>
            </p>
            <p className="sky__sub">
              {describeLikely(forecast)}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function Cloud({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 200 100">
      <path d="M50 90 C20 90 10 64 30 54 C24 30 54 18 70 34 C80 10 124 6 134 36 C158 26 186 44 176 66 C196 72 190 92 168 90 Z" />
    </svg>
  );
}
