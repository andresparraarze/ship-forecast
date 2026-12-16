// "How we got here": replays the release's forecast day by day from Jira's history.
// The sky plays the frames; a strip under it shows the chance over time, the events
// that moved it and a playhead; when it stops, a breakdown says what moved it.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { describeEvent, formatDay, formatPercent } from '@engine/narrate';
import { breakdownStart, replayKey, timelapse, timelineEvents, whatMoved, type Frame, type Move, type TimelineEvent } from '@engine/timelapse';
import type { DayString, ForecastData, RecentDone } from '@engine/types';
import { fetchTimeline } from './api';

/** Milliseconds per replayed day. */
const FRAME_MS = 220;

type Phase = 'idle' | 'loading' | 'playing' | 'paused' | 'done';

interface Replay {
  frames: Frame[];
  events: TimelineEvent[];
  moved: { from: number; to: number; moves: Move[] };
  /** The day the breakdown starts: the last sunny day, or the first replayed one. */
  movedSince: DayString;
  /** replayKey of the data it was built from; a different key means rebuild. */
  key: string;
}

interface Options {
  /** Today's data, as the page forecasts it. */
  data: ForecastData | null;
  versionId: string | null;
  sample: boolean;
  /** False while a what-if is on (the sky shows the what-if then). */
  enabled: boolean;
  /** Opens the sample team; offered when this release has too little history to replay. */
  onSample?: () => void;
}

export interface TimelapseView {
  /** The frame the sky should show, or null for today's forecast. */
  frame: Frame | null;
  /** The button that starts it, for the sky's corner; null when a replay isn't possible. */
  button: ReactNode;
  /** The strip and the breakdown, under the sky; null when idle. */
  panel: ReactNode;
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function mergeDone(a: RecentDone[] = [], b: RecentDone[]): RecentDone[] {
  const byKey = new Map(a.map((t) => [t.key, t]));
  for (const t of b) byKey.set(t.key, t);
  return [...byKey.values()];
}

export function useTimelapse({ data, versionId, sample, enabled, onSample }: Options): TimelapseView {
  const [phase, setPhase] = useState<Phase>('idle');
  const [replay, setReplay] = useState<Replay | null>(null);
  const [idx, setIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [thin, setThin] = useState(false);
  const releaseId = data?.release.id;

  // A different release (or the sample) starts over.
  useEffect(() => {
    setPhase('idle');
    setReplay(null);
    setError(null);
  }, [releaseId, sample]);
  useEffect(() => {
    if (!enabled) setPhase('idle');
  }, [enabled]);

  const today = data ? data.now.slice(0, 10) : null;
  const possible = !!data && enabled && !!data.release.releaseDate && !!today && data.release.releaseDate >= today &&
    data.issues.some((i) => i.statusCategory !== 'done');

  const start = useCallback(async () => {
    if (!data) return;
    setError(null);
    setThin(false);
    if (replay && replay.key === replayKey(data)) {
      setIdx(reducedMotion() ? replay.frames.length - 1 : 0);
      setPhase(reducedMotion() ? 'done' : 'playing');
      return;
    }
    setPhase('loading');
    try {
      let full = data;
      if (!sample && versionId) {
        const t = await fetchTimeline(versionId);
        full = { ...data, recentlyDone: mergeDone(data.recentlyDone, t.done), historyResolved: t.historyResolved, historyDays: t.historyDays };
      }
      // Let the "Rebuilding…" line paint before the simulations run.
      await new Promise((r) => setTimeout(r, 30));
      const frames = timelapse(full);
      if (frames.length < 2) {
        setError('There isn’t enough history in this release to replay yet.');
        setThin(true);
        setPhase('idle');
        return;
      }
      const since = breakdownStart(frames);
      setReplay({ frames, events: timelineEvents(full, frames[0].day), moved: whatMoved(full, since), movedSince: since, key: replayKey(data) });
      const still = reducedMotion();
      setIdx(still ? frames.length - 1 : 0);
      setPhase(still ? 'done' : 'playing');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase('idle');
    }
  }, [data, replay, sample, versionId]);

  useEffect(() => {
    if (phase !== 'playing' || !replay) return;
    const timer = window.setInterval(() => {
      setIdx((i) => {
        if (i + 1 >= replay.frames.length - 1) {
          setPhase('done');
          return replay.frames.length - 1;
        }
        return i + 1;
      });
    }, FRAME_MS);
    return () => window.clearInterval(timer);
  }, [phase, replay]);

  const close = useCallback(() => setPhase('idle'), []);
  const active = phase === 'playing' || phase === 'paused';
  const frame = active && replay ? replay.frames[idx] : null;

  const button = possible ? (
    <button type="button" className="sky__toggle sky__toggle--replay" onClick={start} disabled={phase === 'loading'}>
      <svg viewBox="0 0 12 12" aria-hidden="true" className="sky__toggle-icon">
        <path d="M2 1 L11 6 L2 11 Z" />
      </svg>
      {phase === 'loading' ? 'Rebuilding…' : phase === 'idle' ? 'How we got here' : 'Replay'}
    </button>
  ) : null;

  const panel =
    error ? (
      <p className="timelapse__error" role="status">
        {error}{' '}
        {thin && onSample && !sample && (
          <button type="button" className="link-button link-button--quiet" onClick={onSample}>
            See it with a sample team
          </button>
        )}
      </p>
    ) : phase === 'idle' || phase === 'loading' || !replay ? null : (
      <Strip
        replay={replay}
        idx={idx}
        phase={phase}
        start={today!}
        onSeek={(i) => {
          setIdx(i);
          setPhase(i >= replay.frames.length - 1 ? 'done' : 'paused');
        }}
        onPlay={() => {
          if (idx >= replay.frames.length - 1) setIdx(0);
          setPhase('playing');
        }}
        onPause={() => setPhase('paused')}
        onClose={close}
      />
    );

  return { frame, button, panel };
}

interface StripProps {
  replay: Replay;
  idx: number;
  phase: Phase;
  start: DayString;
  onSeek: (i: number) => void;
  onPlay: () => void;
  onPause: () => void;
  onClose: () => void;
}

const W = 1000;
const H = 84;
const yOf = (chance: number) => 6 + (1 - chance) * (H - 12);

function Strip({ replay, idx, phase, start, onSeek, onPlay, onPause, onClose }: StripProps) {
  const { frames, events, moved } = replay;
  const n = frames.length;
  const xOf = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  const pct = (i: number) => `${(n <= 1 ? 0 : i / (n - 1)) * 100}%`;
  const indexOfDay = useMemo(() => {
    const m = new Map(frames.map((f, i) => [f.day, i]));
    return (day: DayString) => m.get(day) ?? frames.findIndex((f) => f.day >= day);
  }, [frames]);

  const line = frames.map((f, i) => `${xOf(i).toFixed(1)},${yOf(f.chance).toFixed(1)}`).join(' ');
  const played = frames.slice(0, idx + 1).map((f, i) => `${xOf(i).toFixed(1)},${yOf(f.chance).toFixed(1)}`).join(' ');

  // The caption stays on the latest day that had something happen, up to the playhead.
  const caption = useMemo(() => {
    const day = frames[idx].day;
    const seen = events.filter((e) => e.day <= day);
    if (seen.length === 0) return null;
    const lastDay = seen[seen.length - 1].day;
    return { day: lastDay, text: seen.filter((e) => e.day === lastDay).map(describeEvent).join('; ') };
  }, [events, frames, idx]);

  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const seekAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    onSeek(Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * (n - 1)));
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekAt(e.clientX);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => dragging.current && seekAt(e.clientX);
  const onUp = () => {
    dragging.current = false;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') onSeek(Math.max(0, idx - 1));
    else if (e.key === 'ArrowRight') onSeek(Math.min(n - 1, idx + 1));
    else if (e.key === 'Home') onSeek(0);
    else if (e.key === 'End') onSeek(n - 1);
    else return;
    e.preventDefault();
  };

  return (
    <section className="timelapse" aria-label="How we got here">
      <div className="timelapse__head">
        <p className="timelapse__title">
          How we got here: {formatDay(frames[0].day, start)} to today
        </p>
        <div className="timelapse__controls">
          {phase === 'playing' ? (
            <button type="button" className="button" onClick={onPause}>Pause</button>
          ) : (
            <button type="button" className="button" onClick={onPlay}>{idx >= n - 1 ? 'Play again' : 'Play'}</button>
          )}
          <button type="button" className="button" onClick={onClose}>Back to today</button>
        </div>
      </div>

      <div
        ref={track}
        className="timelapse__track"
        role="slider"
        tabIndex={0}
        aria-label="Replayed day"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={idx}
        aria-valuetext={`${formatDay(frames[idx].day, start)}: ${formatPercent(frames[idx].chance)}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="timelapse__chart" aria-hidden="true">
          <rect className="timelapse__zone timelapse__zone--sunny" x="0" y={yOf(1)} width={W} height={yOf(0.75) - yOf(1)} />
          <rect className="timelapse__zone timelapse__zone--cloudy" x="0" y={yOf(0.75)} width={W} height={yOf(0.5) - yOf(0.75)} />
          <rect className="timelapse__zone timelapse__zone--storm" x="0" y={yOf(0.5)} width={W} height={yOf(0) - yOf(0.5)} />
          <polyline className="timelapse__line timelapse__line--ahead" points={line} />
          <polyline className="timelapse__line" points={played} />
        </svg>
        {events.map((e) => {
          const i = indexOfDay(e.day);
          if (i < 0) return null;
          return (
            <span
              key={`${e.day}-${e.kind}`}
              className={`timelapse__event timelapse__event--${e.kind}${i <= idx ? ' timelapse__event--seen' : ''}`}
              style={{ left: pct(i) }}
              title={`${formatDay(e.day, start)}: ${describeEvent(e)}`}
            />
          );
        })}
        <span className="timelapse__head-line" style={{ left: pct(idx) }} />
        <span className="timelapse__dot" style={{ left: pct(idx), top: `${(yOf(frames[idx].chance) / H) * 100}%` }} />
      </div>

      <p className="timelapse__caption" aria-live="polite">
        <strong>{formatDay(frames[idx].day, start)}</strong>: {formatPercent(frames[idx].chance)}
        {caption && (
          <span className="timelapse__what">
            {caption.day === frames[idx].day ? caption.text : `${formatDay(caption.day, start)}: ${caption.text}`}
          </span>
        )}
      </p>

      {phase === 'done' && (
        <Moved moved={moved} since={replay.movedSince} lastSunny={replay.movedSince !== frames[0].day} start={start} />
      )}
    </section>
  );
}

function Moved({ moved, since, lastSunny, start }: { moved: Replay['moved']; since: DayString; lastSunny: boolean; start: DayString }) {
  const max = Math.max(1, ...moved.moves.map((m) => Math.abs(m.points)));
  return (
    <div className="moved">
      <p className="moved__title">
        What moved it since {lastSunny ? 'it was last sunny, ' : ''}
        {formatDay(since, start)}: {formatPercent(moved.from)} to {formatPercent(moved.to)}
      </p>
      {moved.moves.length === 0 ? (
        <p className="moved__none">Nothing moved it by more than a point.</p>
      ) : (
        <ul className="moved__list">
          {moved.moves.map((m) => (
            <li key={m.label} className="moved__row">
              <span className="moved__label">{m.label}</span>
              <span className="moved__bar-track">
                <span
                  className={`moved__bar moved__bar--${m.points < 0 ? 'down' : 'up'}`}
                  style={{ width: `${(Math.abs(m.points) / max) * 100}%` }}
                />
              </span>
              <span className={`moved__points moved__points--${m.points < 0 ? 'down' : 'up'}`}>
                {m.points > 0 ? '+' : '−'}
                {Math.abs(m.points)} {Math.abs(m.points) === 1 ? 'point' : 'points'}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="moved__note">Rebuilt from Jira's history. Tickets moved out of the release can't be seen.</p>
    </div>
  );
}
