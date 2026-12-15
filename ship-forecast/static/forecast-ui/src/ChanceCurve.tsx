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

const shortDay = (day: string) => formatDay(day).split(', ')[1];

export function ChanceCurve({ forecast, baseline }: Props) {
  const days = longest(forecast.curve, baseline?.curve ?? []).map((p) => p.day);
  const n = Math.max(2, days.length);
  const x = (i: number) => PAD.left + (i / (n - 1)) * (W - PAD.left - PAD.right);
  const y = (c: number) => PAD.top + (1 - c) * (H - PAD.top - PAD.bottom);
  const line = (curve: CurvePoint[]) => curve.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.chance).toFixed(1)}`).join(' ');

  const dueIdx = forecast.dueDate ? lastIndexOnOrBefore(days, forecast.dueDate) : -1;
  const dueChance = forecast.chanceByDue;
  const area = `${line(forecast.curve)} L${x(forecast.curve.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;

  const label =
    `Chance of finishing by each date. ` +
    (dueChance !== null && forecast.dueDate ? `${formatPercent(dueChance)} by the due date ${formatDay(forecast.dueDate)}. ` : '') +
    (forecast.p85 ? `85% by ${formatDay(forecast.p85)}.` : '');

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

        {dueIdx >= 0 && dueChance !== null && (
          <g>
            <line className="curve__due" x1={x(dueIdx)} x2={x(dueIdx)} y1={PAD.top} y2={y(0)} />
            <circle className="curve__dot" cx={x(dueIdx)} cy={y(dueChance)} r={5} />
            <text className="curve__due-label" x={x(dueIdx) + 8} y={Math.max(PAD.top + 12, y(dueChance) - 8)}>
              {formatPercent(dueChance)} by due date
            </text>
          </g>
        )}

        <text className="curve__axis" x={x(0)} y={H - 10} textAnchor="start">
          {shortDay(days[0])}
        </text>
        {dueIdx > 0 && dueIdx < n - 1 && (
          <text className="curve__axis curve__axis--due" x={x(dueIdx)} y={H - 10} textAnchor="middle">
            {shortDay(days[dueIdx])}
          </text>
        )}
        <text className="curve__axis" x={x(n - 1)} y={H - 10} textAnchor="end">
          {shortDay(days[n - 1])}
        </text>
      </svg>
    </figure>
  );
}

function longest(a: CurvePoint[], b: CurvePoint[]) {
  return a.length >= b.length ? a : b;
}

function lastIndexOnOrBefore(days: string[], day: string) {
  let idx = -1;
  days.forEach((d, i) => {
    if (d <= day) idx = i;
  });
  return idx;
}
