// Chance-by-date curve, drawn by hand in SVG. After a what-if, the previous
// curve stays as a dashed ghost so the shift is visible.
import type { CurvePoint, Forecast } from '@engine/forecast';
import { formatDay, formatPercent } from '@engine/narrate';

interface Props {
  forecast: Forecast;
  baseline: Forecast | null;
}

const W = 640;
const H = 220;
const PAD = { left: 40, right: 16, top: 16, bottom: 34 };

/** "Thu, Dec 24" -> "Dec 24"; "Thu, Nov 18, 2027" -> "Nov 18, 2027". */
const shortDay = (day: string, start: string) => formatDay(day, start).split(', ').slice(1).join(', ');

export function ChanceCurve({ forecast, baseline }: Props) {
  // Points are placed by working day, so a thinned long curve and the what-if ghost line up.
  const last = longest(forecast.curve, baseline?.curve ?? []);
  const lastPoint = last[last.length - 1];
  const span = Math.max(1, lastPoint?.index ?? 1);
  const x = (index: number) => PAD.left + (index / span) * (W - PAD.left - PAD.right);
  const y = (c: number) => PAD.top + (1 - c) * (H - PAD.top - PAD.bottom);
  const line = (curve: CurvePoint[]) =>
    curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.index).toFixed(1)},${y(p.chance).toFixed(1)}`).join(' ');

  const due = forecast.dueDate ? lastOnOrBefore(forecast.curve, forecast.dueDate) : null;
  const dueChance = forecast.chanceByDue;
  const end = forecast.curve[forecast.curve.length - 1];
  const area = `${line(forecast.curve)} L${x(end?.index ?? 0)},${y(0)} L${x(0)},${y(0)} Z`;
  const start = forecast.start;

  const label =
    `Chance of finishing by each date. ` +
    (dueChance !== null && forecast.dueDate ? `${formatPercent(dueChance)} by the due date ${formatDay(forecast.dueDate, start)}. ` : '') +
    (forecast.p85 ? `85% by ${formatDay(forecast.p85, start)}.` : '');

  return (
    <figure className="curve">
      <figcaption className="panel-title">Chance of being done, by date</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {[0, 0.5, 1].map((c) => (
          <g key={c}>
            <line className="curve__grid" x1={PAD.left} x2={W - PAD.right} y1={y(c)} y2={y(c)} />
            <text className="curve__axis" x={PAD.left - 8} y={y(c) + 4} textAnchor="end">
              {c * 100}%
            </text>
          </g>
        ))}
        {baseline && <path className="curve__ghost" d={line(baseline.curve)} />}
        <path className="curve__area" d={area} />
        <path className="curve__line" d={line(forecast.curve)} />

        {due && dueChance !== null && (
          <g>
            <line className="curve__due" x1={x(due.index)} x2={x(due.index)} y1={PAD.top} y2={y(0)} />
            <circle className="curve__dot" cx={x(due.index)} cy={y(dueChance)} r={5} />
            <text
              className="curve__due-label"
              x={x(due.index) + (due.index / span > 0.7 ? -8 : 8)}
              textAnchor={due.index / span > 0.7 ? 'end' : 'start'}
              y={Math.max(PAD.top + 12, y(dueChance) - 8)}
            >
              {formatPercent(dueChance)} by due date
            </text>
          </g>
        )}

        {lastPoint && (
          <>
            <text className="curve__axis" x={x(0)} y={H - 10} textAnchor="start">
              {shortDay(last[0].day, start)}
            </text>
            {due && due.index / span > 0.12 && due.index / span < 0.82 && (
              <text className="curve__axis curve__axis--due" x={x(due.index)} y={H - 10} textAnchor="middle">
                {shortDay(due.day, start)}
              </text>
            )}
            <text className="curve__axis" x={x(span)} y={H - 10} textAnchor="end">
              {shortDay(lastPoint.day, start)}
            </text>
          </>
        )}
      </svg>
    </figure>
  );
}

function longest(a: CurvePoint[], b: CurvePoint[]) {
  return a.length >= b.length ? a : b;
}

function lastOnOrBefore(curve: CurvePoint[], day: string): CurvePoint | null {
  let found: CurvePoint | null = null;
  for (const p of curve) if (p.day <= day) found = p;
  return found;
}
