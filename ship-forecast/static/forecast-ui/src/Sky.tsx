// The forecast's hero: a sky whose weather and number change with the chance of shipping.
import type { Forecast } from '@engine/forecast';
import { formatDay } from '@engine/narrate';
import { useAnimatedNumber } from './useAnimatedNumber';

interface Props {
  forecast: Forecast;
  releaseName: string;
}

export function Sky({ forecast, releaseName }: Props) {
  const weather = forecast.remaining === 0 ? 'sunny' : forecast.weather ?? 'none';
  const chance = forecast.remaining === 0 ? 1 : forecast.chanceByDue;
  const shown = useAnimatedNumber(chance === null ? 0 : chance * 100);
  const pct = chance === null ? null : chance <= 0 ? 0 : chance >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(shown)));

  return (
    <section className={`sky sky--${weather}`} aria-live="polite">
      <div className="sky__bg sky__bg--sunny" />
      <div className="sky__bg sky__bg--cloudy" />
      <div className="sky__bg sky__bg--storm" />
      <div className="sky__bg sky__bg--none" />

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
        {forecast.remaining === 0 ? (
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
              Most likely done {forecast.p50 ? formatDay(forecast.p50, forecast.start) : 'after a year'}. 85% sure by{' '}
              {forecast.p85 ? formatDay(forecast.p85, forecast.start) : 'after a year'}.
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
