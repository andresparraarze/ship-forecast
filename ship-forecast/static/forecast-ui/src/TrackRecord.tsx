// Track record: the last few finished releases, replayed from two weeks before
// their due dates with only what was known then. Proof the forecast is worth trusting.
import { useEffect, useMemo, useState } from 'react';
import { workingDaysBetween } from '@engine/dates';
import { describeReplay, describeTrackRecord, formatDay } from '@engine/narrate';
import { replayAll, type Replay, type TrackRecordData } from '@engine/replay';
import { fetchTrackRecord } from './api';

/** `sample`: the sample team's made-up history, shown instead of this project's. */
export function TrackRecord({ sample }: { sample?: TrackRecordData }) {
  const [data, setData] = useState<TrackRecordData | null>(sample ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (sample) return setData(sample);
    fetchTrackRecord()
      .then(setData)
      .catch(() => setFailed(true));
  }, [sample]);

  const replays = useMemo(() => (data ? replayAll(data) : null), [data]);

  if (failed || !replays) return null; // Secondary panel: stay quiet rather than distract.
  return (
    <section className="record" aria-labelledby="record-title">
      <h2 className="panel-title" id="record-title">
        Track record
      </h2>
      {replays.length === 0 ? (
        <p className="empty">
          When a release with a due date is marked released, Shipcast replays it here: what it would have said two weeks
          out, and when the release really finished.
        </p>
      ) : (
        <>
          <p className="record__summary">{describeTrackRecord(replays)}</p>
          <p className="record__key" aria-hidden="true">
            <span className="record__swatch record__swatch--range" /> what it would have said, most likely to 85% sure
            <span className="record__swatch record__swatch--due" /> due date
            <span className="record__swatch record__swatch--actual" /> when it finished
          </p>
          <ul className="record__list">
            {replays.map((r) => (
              <li key={r.release} className="record__item">
                <Strip replay={r} />
                <p className="record__text">
                  {describeReplay(r)}
                  {r.addedLater > 0 &&
                    ` ${r.addedLater} ticket${r.addedLater === 1 ? ' was' : 's were'} added after that point.`}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const W = 640;
const H = 34;
const PAD = 6;

/** From the call day: the forecast's likely range (most likely to 85% sure), the due date, and the real finish. */
function Strip({ replay: r }: { replay: Replay }) {
  const days = [r.dueDate, r.actualFinish, r.p50, r.p85].filter((d): d is string => !!d).sort();
  const end = days[days.length - 1];
  const span = Math.max(1, workingDaysBetween(r.callDay, end) + 1);
  const x = (day: string) => PAD + (Math.min(workingDaysBetween(r.callDay, day), span) / span) * (W - 2 * PAD);
  const mid = H / 2;

  return (
    <svg
      className="record__strip"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${r.release}: forecast ${r.p50 ? formatDay(r.p50) : 'over a year'}, finished ${formatDay(r.actualFinish)}`}
    >
      <line className="record__axis" x1={PAD} x2={W - PAD} y1={mid} y2={mid} />
      {r.p50 && (
        <rect
          className="record__range"
          x={x(r.p50)}
          y={mid - 7}
          width={Math.max(6, x(r.p85 ?? r.p50) - x(r.p50) + 6)}
          height={14}
          rx={7}
        />
      )}
      <line className="record__due" x1={x(r.dueDate) + 3} x2={x(r.dueDate) + 3} y1={2} y2={H - 2} />
      <circle className="record__actual" cx={x(r.actualFinish) + 3} cy={mid} r={5} />
    </svg>
  );
}
