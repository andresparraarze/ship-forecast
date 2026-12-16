// "Where it lands": the forecast as a hurricane cone on a calendar. Dots are the
// chance of finishing on each day, the band is where 9 in 10 simulated futures
// finish, and the storm symbol marks the most likely day.
import { buildCone, type Cone as ConeData, type ConeCell } from '@engine/cone';
import type { Forecast } from '@engine/forecast';
import { describeLanding, formatDay, formatPercent } from '@engine/narrate';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export function Cone({ forecast }: { forecast: Forecast }) {
  const cone = buildCone(forecast);
  if (!cone) return null;
  const start = forecast.start;
  const byDay = cone.unit === 'day';

  return (
    <section className="cone" aria-labelledby="cone-title">
      <h2 className="panel-title" id="cone-title">
        Where it lands
      </h2>
      <p className="cone__summary">{describeLanding(forecast)}</p>
      <Key unit={cone.unit} />
      <table className={`cone__table cone__table--${cone.unit}`}>
        <thead>
          <tr>
            <th scope="col" className="cone__corner">
              <span className="visually-hidden">{byDay ? 'Week of' : 'Month'}</span>
            </th>
            {byDay ? (
              WEEKDAYS.map((d) => (
                <th scope="col" key={d}>
                  {d}
                </th>
              ))
            ) : (
              <th scope="col" colSpan={5} className="cone__weeks-head">
                Weeks, by their Monday
              </th>
            )}
            <th scope="col" className="cone__by-head">
              {byDay ? 'By Friday' : 'By month end'}
            </th>
          </tr>
        </thead>
        <tbody>
          {cone.rows.map((row) =>
            row.gap ? (
              <tr key={row.from} className="cone__gap">
                <th scope="row" className="cone__row-label">
                  {monthRange(row.from, row.gap, start)}
                </th>
                <td colSpan={5}>
                  {row.by > 0 ? 'Almost no' : 'No'} simulated futures finish {sameMonth(row.from, row.gap) ? 'this month' : 'in these months'}.
                </td>
                <td className="cone__by">{formatPercent(row.by)}</td>
              </tr>
            ) : (
            <tr key={row.from}>
              <th scope="row" className="cone__row-label">
                {byDay ? shortDate(row.from) : monthLabel(row.from, start)}
              </th>
              {row.cells.map((cell, k) =>
                cell ? <Cell key={cell.from} cell={cell} cone={cone} start={start} prev={row.cells[k - 1] ?? null} next={row.cells[k + 1] ?? null} /> : <td key={k} className="cone__cell cone__cell--empty" />,
              )}
              <td className="cone__by">{formatPercent(row.by)}</td>
            </tr>
            ),
          )}
        </tbody>
      </table>
    </section>
  );
}

function Cell({
  cell,
  cone,
  start,
  prev,
  next,
}: {
  cell: ConeCell;
  cone: ConeData;
  start: string;
  prev: ConeCell | null;
  next: ConeCell | null;
}) {
  const byDay = cone.unit === 'day';
  // Dot area follows the chance, so twice as likely looks twice as big.
  const r = cone.peak > 0 && cell.chance > 0 ? Math.max(1.6, 9 * Math.sqrt(cell.chance / cone.peak)) : 0;
  const classes = [
    'cone__cell',
    cell.inCone && 'cone__cell--in',
    cell.inCone && !prev?.inCone && 'cone__cell--cone-start',
    cell.inCone && !next?.inCone && 'cone__cell--cone-end',
    cell.due && 'cone__cell--due',
    cell.off && 'cone__cell--off',
  ]
    .filter(Boolean)
    .join(' ');
  const when = byDay ? formatDay(cell.from, start) : `the week of ${formatDay(cell.from, start)}`;
  const label =
    `${when}: ${formatPercent(cell.chance)} chance it finishes ${byDay ? 'that day' : 'that week'}, ` +
    `${formatPercent(cell.by)} by the end of it` +
    (cell.likely ? '. Most likely finish' : '') +
    (cell.due ? '. Due date' : '') +
    (cell.off ? '. Day off' : '');

  return (
    <td className={classes} aria-label={label}>
      <span className="cone__date" aria-hidden="true">
        {Number(cell.from.slice(8, 10))}
        {cell.due && <span className="cone__due-tag">Due</span>}
        {cell.off && !cell.due && <span className="cone__off-tag">off</span>}
      </span>
      <svg className="cone__mark" viewBox="-12 -12 24 24" aria-hidden="true">
        {cell.likely ? (
          <g className="cone__eye">
            <path d="M-2.5,-3.6 C-8,-4.5 -9.5,-9 -5,-11.5" />
            <path d="M2.5,3.6 C8,4.5 9.5,9 5,11.5" />
            <circle r={4.2} />
          </g>
        ) : (
          r > 0 && <circle className="cone__dot" r={r} />
        )}
      </svg>
    </td>
  );
}

function Key({ unit }: { unit: ConeData['unit'] }) {
  return (
    <p className="cone__key" aria-hidden="true">
      <span className="cone__key-dot" /> chance it finishes that {unit === 'day' ? 'day' : 'week'}
      <span className="cone__key-band" /> where 9 in 10 futures finish
      <svg className="cone__key-eye" viewBox="-12 -12 24 24">
        <g className="cone__eye">
          <path d="M-2.5,-3.6 C-8,-4.5 -9.5,-9 -5,-11.5" />
          <path d="M2.5,3.6 C8,4.5 9.5,9 5,11.5" />
          <circle r={4.2} />
        </g>
      </svg>{' '}
      most likely
      <span className="cone__key-due" /> due date
    </p>
  );
}

function shortDate(day: string): string {
  return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
}

function monthLabel(monday: string, start: string): string {
  const month = MONTHS[Number(monday.slice(5, 7)) - 1];
  return monday.slice(0, 4) === start.slice(0, 4) ? month : `${month} ${monday.slice(0, 4)}`;
}

const sameMonth = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7);

function monthRange(from: string, to: string, start: string): string {
  if (sameMonth(from, to)) return monthLabel(from, start);
  const first = MONTHS[Number(from.slice(5, 7)) - 1];
  // Name the year once, on the end, unless the range starts in another year than it ends.
  return from.slice(0, 4) === to.slice(0, 4) ? `${first}–${monthLabel(to, start)}` : `${monthLabel(from, start)}–${monthLabel(to, start)}`;
}
