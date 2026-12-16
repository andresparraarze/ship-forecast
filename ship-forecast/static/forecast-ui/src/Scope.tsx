// The release's open tickets, riskiest first. Drag a ticket (or use its button)
// into "Left out" to see the forecast without it. Nothing is changed in Jira.
//
// Dragging uses pointer events rather than HTML5 drag-and-drop: it works the same
// with mouse, trackpad and touch, and draws a ticket card that follows the pointer.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { router } from '@forge/bridge';
import { describeSignals } from '@engine/narrate';
import type { IssueRisk } from '@engine/risks';
import type { IssueSnapshot } from '@engine/types';

interface Props {
  issues: IssueSnapshot[];
  risks: IssueRisk[];
  excluded: string[];
  doneCount: number;
  onExclude: (key: string) => void;
  onRestore: (key: string) => void;
  onRestoreAll: () => void;
  /** False for the sample team: its tickets aren't in Jira, so their keys don't open anything. */
  linked?: boolean;
}

type Zone = 'out' | 'in';

interface Drag {
  issue: IssueSnapshot;
  from: Zone;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  over: Zone | null;
}

/** Pixels the pointer must travel before a press becomes a drag (so clicks still work). */
const DRAG_THRESHOLD = 5;

export function Scope({ issues, risks, excluded, doneCount, onExclude, onRestore, onRestoreAll, linked = true }: Props) {
  const riskByKey = new Map(risks.map((r) => [r.key, r]));
  const excludedSet = new Set(excluded);
  const inRelease = issues
    .filter((i) => !excludedSet.has(i.key))
    .sort((a, b) => (riskByKey.get(b.key)?.score ?? 0) - (riskByKey.get(a.key)?.score ?? 0) || compareKeys(a.key, b.key));
  const leftOut = excluded.map((k) => issues.find((i) => i.key === k)).filter((i): i is IssueSnapshot => !!i);

  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  const startDrag = (issue: IssueSnapshot, from: Zone) => (e: ReactPointerEvent<HTMLLIElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ issue, from, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, active: false, over: null });
  };

  const moveDrag = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const active = d.active || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > DRAG_THRESHOLD;
    const zoneEl = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-zone]');
    setDrag({ ...d, x: e.clientX, y: e.clientY, active, over: (zoneEl?.dataset.zone as Zone | undefined) ?? null });
  };

  const endDrag = () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d?.active || !d.over || d.over === d.from) return;
    if (d.over === 'out') onExclude(d.issue.key);
    else onRestore(d.issue.key);
  };

  // Escape cancels a drag in progress.
  useEffect(() => {
    if (!drag?.active) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrag(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drag?.active]);

  const rowProps = (issue: IssueSnapshot, from: Zone) => ({
    onPointerDown: startDrag(issue, from),
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: () => setDrag(null),
    dragging: drag?.active === true && drag.issue.key === issue.key,
  });

  const target = drag?.active ? drag.over : null;

  return (
    <div className={`scope${drag?.active ? ' is-dragging' : ''}`}>
      <Zone zone="out" highlight={target === 'out' && drag?.from === 'in'} className="scope__out">
        <h2 className="panel-title">
          Left out <span className="count">{leftOut.length}</span>
          {leftOut.length > 0 && (
            <button type="button" className="link-button" onClick={onRestoreAll}>
              Put all back
            </button>
          )}
        </h2>
        {leftOut.length === 0 ? (
          <p className="empty">Drag tickets here to see the forecast without them. Nothing changes in Jira.</p>
        ) : (
          <ul>
            {leftOut.map((i) => (
              <Ticket key={i.key} issue={i} linked={linked} action="Put back" onAction={() => onRestore(i.key)} {...rowProps(i, 'out')} />
            ))}
          </ul>
        )}
      </Zone>

      <Zone zone="in" highlight={target === 'in' && drag?.from === 'out'} className="scope__list">
        <h2 className="panel-title">
          Open in this release <span className="count">{inRelease.length}</span>
          {doneCount > 0 && <span className="panel-note">{doneCount} already done</span>}
        </h2>
        {inRelease.length === 0 ? (
          <p className="empty">Every open ticket is left out. Put some back to see a real forecast.</p>
        ) : (
          <ul>
            {inRelease.map((i) => (
              <Ticket
                key={i.key}
                issue={i}
                linked={linked}
                risk={riskByKey.get(i.key)}
                action="Leave out"
                onAction={() => onExclude(i.key)}
                {...rowProps(i, 'in')}
              />
            ))}
          </ul>
        )}
      </Zone>

      {drag?.active && (
        <div className="drag-card" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <strong>{drag.issue.key}</strong> {drag.issue.summary}
        </div>
      )}
    </div>
  );
}

interface TicketProps {
  issue: IssueSnapshot;
  linked: boolean;
  risk?: IssueRisk;
  action: string;
  onAction: () => void;
  dragging: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
}

function Ticket({ issue, linked, risk, action, onAction, dragging, ...pointer }: TicketProps) {
  return (
    <li className={`ticket${risk ? ' ticket--risky' : ''}${dragging ? ' is-lifted' : ''}`} {...pointer}>
      <div className="ticket__main">
        {linked ? (
          <button type="button" className="ticket__key" onClick={() => void router.open(`/browse/${issue.key}`)}>
            {issue.key}
          </button>
        ) : (
          <span className="ticket__key ticket__key--plain">{issue.key}</span>
        )}
        <span className="ticket__summary">{issue.summary}</span>
        <span className={`status status--${issue.statusCategory}`}>{issue.statusName}</span>
        <button type="button" className="ticket__action" onClick={onAction}>
          {action}
        </button>
      </div>
      {risk && (
        <p className="ticket__reasons">{describeSignals(risk.signals)}</p>
      )}
    </li>
  );
}

function Zone({ zone, highlight, className, children }: { zone: Zone; highlight: boolean; className: string; children: ReactNode }) {
  return (
    <section data-zone={zone} className={`${className}${highlight ? ' is-drop-target' : ''}`}>
      {children}
    </section>
  );
}

function compareKeys(a: string, b: string) {
  return a.localeCompare(b, undefined, { numeric: true });
}
