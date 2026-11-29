import { ArrowRight, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Assignment } from '../../backend/types';
import { FIELD_HINT, FIELD_IDS, FIELD_LABEL, FIELD_WHEEL_LABEL } from '../../domain/assignments/fields';
import type { WorldId } from '../../domain/assignments/types';
import { loadRules } from '../../domain/chef/rules';
import { useApp } from '../../state/appStore';
import { formatDeadline } from '../auftraege/format';
import { polar, sectorPath, SEGMENT_DEG, SPIN_MS, targetRotation } from './wheelGeometry';
import { useWheelStatus } from './useWheel';
import './gluecksrad.css';

const SIZE = 360;
const C = SIZE / 2;
const R_OUT = 172;
const R_RIM = 160;
const R_IN = 44;
const R_TEXT = 58;

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const slotTime = new Intl.DateTimeFormat('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
/** „Do., 00:00“ in Ortszeit. */
const formatSlotTime = (ts: number) => slotTime.format(new Date(ts));

/** Das Rad: Segmente mit Farbe und Beschriftung (nie nur Farbe), der Zeiger sitzt oben und steht fest. */
function Wheel({ rotation, ms }: { rotation: number; ms: number }) {
  return (
    <div className="rad-wrap">
      <div className="rad-pointer" aria-hidden="true" />
      <div className="rad-rotor" style={{ transform: `rotate(${rotation}deg)`, ['--rad-ms' as string]: `${ms}ms` }} data-testid="rad-rotor" data-rotation={rotation.toFixed(1)}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="rad-svg" aria-hidden="true" focusable="false">
          {FIELD_IDS.map((id, i) => {
            const from = i * SEGMENT_DEG;
            const to = from + SEGMENT_DEG;
            const mid = from + SEGMENT_DEG / 2;
            const left = mid > 180;
            const lines = FIELD_WHEEL_LABEL[id];
            const turn = left ? mid + 90 : mid - 90;
            const x = left ? C - R_TEXT : C + R_TEXT;
            return (
              <g key={id} data-field={id}>
                <path d={sectorPath(C, C, R_IN, R_OUT, from, to)} className="rad-seg" style={{ fill: `hsl(var(--seg-h${i + 1}) var(--seg-sat) var(--seg-lum))` }} />
                <path d={sectorPath(C, C, R_RIM, R_OUT, from, to)} className="rad-edge" style={{ fill: `hsl(var(--seg-h${i + 1}) var(--seg-edge-sat) var(--seg-edge-lum))` }} />
                <g transform={`rotate(${turn} ${C} ${C})`}>
                  {lines.map((line, k) => (
                    <text key={line} x={x} y={C + (k - (lines.length - 1) / 2) * 14} textAnchor={left ? 'end' : 'start'} dominantBaseline="central" className="rad-label">
                      {line}
                    </text>
                  ))}
                </g>
              </g>
            );
          })}
          {FIELD_IDS.map((id, i) => {
            const p = polar(C, C, R_IN, i * SEGMENT_DEG);
            const q = polar(C, C, R_OUT, i * SEGMENT_DEG);
            return <line key={id} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="rad-sep" />;
          })}
          <circle cx={C} cy={C} r={R_IN} className="rad-hub" />
        </svg>
      </div>
    </div>
  );
}

function FieldBadge({ field }: { field: WorldId }) {
  const i = FIELD_IDS.indexOf(field);
  return (
    <span className="rad-field">
      <span className="rad-dot" aria-hidden="true" style={{ background: `hsl(var(--seg-h${i + 1}) var(--seg-edge-sat) var(--seg-edge-lum))` }} />
      {FIELD_LABEL[field]}
    </span>
  );
}

/** Ergebnis: Feld, neuer Auftrag, „Zum Auftrag“. */
function Result({ a, auto }: { a: Assignment; auto: boolean }) {
  const field = a.slot?.field ?? 'betrieb';
  return (
    <div className="rad-result" data-testid="rad-ergebnis">
      <p className="rad-result-kicker">{auto ? 'Automatisch gedreht' : 'Gedreht'}</p>
      <h3>
        <FieldBadge field={field} />
      </h3>
      <p className="rad-result-hint">{FIELD_HINT[field]}</p>
      <p className="rad-result-title">
        <strong>
          Auftrag #{a.number}: {a.title}
        </strong>
        <span className="muted"> · Frist {formatDeadline(a.deadline)}</span>
      </p>
      <div className="actions">
        <Link to={`/auftraege/${a.id}`} className="btn btn-primary pressable">
          Zum Auftrag <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

/**
 * Glücksrad (Chefbüro, oberste Karte). Das Ziel steht mit dem Slot fest: Das Rad landet auf dem Feld, aus dem der Auftrag
 * gezogen wird, und beim erneuten Öffnen ändert sich nichts. Bei „Bewegung reduzieren“ entfällt die Drehung, das Ergebnis
 * blendet kurz ein.
 */
export function Gluecksrad() {
  const status = useWheelStatus();
  const spinWheel = useApp((s) => s.spinWheel);
  const markRevealed = useApp((s) => s.markRevealed);
  const [rotation, setRotation] = useState(0);
  const [ms, setMs] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ assignment: Assignment; auto: boolean } | null>(null);
  const [announce, setAnnounce] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rotationRef = useRef(0);
  const playedAuto = useRef<string | null>(null);
  const rules = loadRules();

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const play = (a: Assignment, auto: boolean) => {
    const slot = a.slot;
    if (!slot) return;
    const quick = reduced();
    const next = targetRotation(rotationRef.current, slot.field, slot.id);
    rotationRef.current = next;
    setResult(null);
    setRunning(true);
    setMs(quick ? 0 : SPIN_MS);
    setRotation(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        setRunning(false);
        setResult({ assignment: a, auto });
        setAnnounce(`${auto ? 'Automatisch gedreht' : 'Gedreht'}: ${FIELD_LABEL[slot.field]}. Dein neuer Auftrag ist ${a.title}.`);
        if (auto) markRevealed(a.id);
      },
      quick ? 150 : SPIN_MS + 250,
    );
  };

  // Ein neuer Dreh ist da: das alte Ergebnis weicht der neuen Einladung zum Drehen.
  const ready0 = status?.kind === 'ready';
  useEffect(() => {
    if (ready0 && !running) setResult(null);
  }, [ready0, running]);

  // Automatisch ausgegebener Auftrag: das Rad dreht beim Öffnen einmal von selbst, dann steht das Ergebnis da.
  const reveal = status?.kind === 'reveal' ? status.assignment : null;
  useEffect(() => {
    if (!reveal || running || playedAuto.current === reveal.id) return;
    const t = setTimeout(() => {
      playedAuto.current = reveal.id;
      play(reveal, true);
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal?.id, running]);

  const onSpin = () => {
    if (status?.kind !== 'ready' || running) return;
    const a = spinWheel(status.slotId);
    if (a) play(a, false);
  };

  const ready = status?.kind === 'ready' && !running;
  let line: string;
  switch (status?.kind) {
    case 'ready':
      line = `Bereit – du kannst bis ${formatSlotTime(status.spinUntil)} Uhr drehen. Danach dreht es sich von selbst.`;
      break;
    case 'blocked':
      line = status.reason === 'vacation' ? 'Urlaub – der Dreh wartet bis zum Urlaubsende.' : `Erst abgeben – ${rules.schedule.maxOpen} Aufträge sind noch offen. Gib einen ab, dann wird der Dreh frei.`;
      break;
    case 'idle':
      line = `Nächster Dreh: ${formatSlotTime(status.nextAt)} Uhr`;
      break;
    case 'reveal':
    case 'due-auto':
      line = 'Automatisch gedreht – du hast die 24 Stunden nicht genutzt.';
      break;
    default:
      line = 'Wird geladen …';
  }
  if (running) line = 'Das Rad dreht sich …';
  else if (result) line = result.auto ? 'Automatisch gedreht – das Ergebnis steht fest.' : 'Gedreht – das Ergebnis steht fest.';
  const shown = result ?? (status?.kind === 'idle' && status.last?.slot ? { assignment: status.last, auto: status.last.slot.auto } : null);

  return (
    <section className="card rad" aria-labelledby="rad-h" data-testid="gluecksrad" data-state={running ? 'dreht' : (result ? 'ergebnis' : status?.kind ?? 'laedt')}>
      <div className="rad-grid">
        <div className="rad-stage">
          <Wheel rotation={rotation} ms={ms} />
        </div>
        <div className="rad-side">
          <h2 id="rad-h">Glücksrad</h2>
          <p className="rad-line" data-testid="rad-status">
            {line}
          </p>
          <div className="actions">
            <button type="button" className="btn btn-primary pressable" disabled={!ready} onClick={onSpin} data-testid="rad-drehen">
              <RotateCw aria-hidden="true" /> {running ? 'Dreht …' : 'Drehen'}
            </button>
          </div>
          {shown && !running && <Result a={shown.assignment} auto={shown.auto} />}
          <details className="rad-regeln">
            <summary>So funktioniert das Glücksrad</summary>
            <ul>
              <li>Zweimal pro Woche beginnt ein Dreh: montags und donnerstags um 00:00 Uhr.</li>
              <li>Du drehst selbst und hast dafür {rules.schedule.autoAfterHours} Stunden Zeit. Danach gibt die App den Auftrag von selbst aus, und das Rad dreht beim nächsten Öffnen einmal von allein.</li>
              <li>Die Frist endet am Beginn des nächsten Dreh-Tages um {rules.schedule.deadlineHour}:00 Uhr, also donnerstags oder montags. Ein spät ausgegebener Auftrag hat mindestens {rules.schedule.minWorkHours} Stunden Zeit.</li>
              <li>Höchstens {rules.schedule.maxOpen} Aufträge sind gleichzeitig offen. Sind es zwei, heißt es „Erst abgeben“: Der Dreh wartet, und die 24 Stunden laufen erst, wenn ein Platz frei ist.</li>
              <li>Nach langer Pause bekommst du höchstens einen Auftrag, nicht alle verpassten. Das kostet keine Punkte.</li>
              <li>Im Urlaub gibt es keinen Dreh, und laufende Fristen verlängern sich.</li>
            </ul>
          </details>
          <p className="sr-only" id="rad-felder">
            Das Rad hat {FIELD_IDS.length} Felder: {FIELD_IDS.map((f) => FIELD_LABEL[f]).join(', ')}.
          </p>
          <p className="sr-only" role="status" aria-live="polite" data-testid="rad-live">
            {announce}
          </p>
        </div>
      </div>
    </section>
  );
}
