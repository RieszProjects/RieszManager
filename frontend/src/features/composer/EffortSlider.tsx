/** Codex-style effort slider for the model menu: dragging only previews, releasing commits.
 *
 * The DSH plugin this borrows its interaction from patches an external host's menu DOM.
 * RieszManager owns its menu, so the slider is a normal controlled component: the model's
 * `supportedEffortLevels` are the stops, pointer movement is local state, and `onCommit`
 * is called once (after release, or on an arrow/Home/End key) with the chosen level.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { effortLabel } from "@/lib/format";
import { UNSET_EFFORT } from "./effortLevels";

interface EffortSliderProps {
  levels: string[];
  value: string | null | undefined;
  /** The model's own default, used only for the knob when no session value is stored yet. */
  fallback?: string | null;
  disabled?: boolean;
  onCommit: (effort: string) => boolean | void | Promise<boolean | void>;
}

/** Both ends are pulled toward the page colour; the leading edge warms as effort rises. */
function toneAt(pct: number): string {
  return `color-mix(in srgb, var(--rz-effort-high) ${pct * 100}%, var(--rz-effort-low))`;
}

export function EffortSlider({ levels, value, fallback, disabled = false, onCommit }: EffortSliderProps) {
  // The provider's literal "default" is an empty selection, never a stop users can commit.
  const stops = levels.filter((level) => level !== UNSET_EFFORT);
  const track = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const activePointer = useRef<number | null>(null);
  const windowDragEnd = useRef<((event: PointerEvent) => void) | null>(null);
  /** Pointer position while dragging, continuous between the discrete stops. */
  const [dragPct, setDragPct] = useState<number | null>(null);
  /** The request in flight: the control stays locked until onCommit settles. */
  const [pending, setPending] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);

  // A slow request stays applied and locked. The API has its own (longer) timeout;
  // rolling back here would falsely imply cancellation and permit a competing change.
  useEffect(() => {
    setSlow(false);
    if (pending === null) return;
    const timer = window.setTimeout(() => setSlow(true), 10000);
    return () => window.clearTimeout(timer);
  }, [pending]);

  const releaseWindowDrag = () => {
    if (!windowDragEnd.current) return;
    window.removeEventListener("pointerup", windowDragEnd.current, true);
    window.removeEventListener("pointercancel", windowDragEnd.current, true);
    windowDragEnd.current = null;
  };
  // Window listeners are attached on pointerdown; drop them if the menu closes mid-drag.
  useEffect(() => releaseWindowDrag, []);

  const wanted = pending ?? value ?? fallback ?? null;
  const settledIndex = wanted !== null && stops.includes(wanted) ? stops.indexOf(wanted) : -1;
  const activeIndex = dragPct === null ? settledIndex : Math.round(dragPct * (stops.length - 1));
  const pct = dragPct ?? (activeIndex >= 0 && stops.length > 1 ? activeIndex / (stops.length - 1) : 0);
  const hasSelection = activeIndex >= 0;
  const fromModelDefault = dragPct === null && pending === null && value == null && settledIndex >= 0;
  const shown = hasSelection ? effortLabel(stops[activeIndex]) : "默认";
  const shownWithOrigin = fromModelDefault ? `默认 · ${shown}` : shown;
  // The neutral state has no level to announce: aria-valuenow keeps the number ARIA requires,
  // while the text read aloud says exactly that no level is set.
  const spoken = hasSelection ? shownWithOrigin : "默认（未指定档位）";
  const announced = slow ? `${spoken}，仍在应用` : spoken;
  const busy = pending !== null;

  const pctAt = (clientX: number): number => {
    const box = rail.current?.getBoundingClientRect();
    if (!box || box.width === 0) return 0;
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  };
  const indexAt = (clientX: number): number => Math.round(pctAt(clientX) * (stops.length - 1));

  const finishDrag = (pointerId: number, clientX: number, apply: boolean) => {
    if (activePointer.current !== pointerId) return;
    activePointer.current = null;
    releaseWindowDrag();
    const index = indexAt(clientX);
    setDragPct(null);
    if (apply) void commit(index);
  };

  const commit = async (index: number) => {
    const next = stops[index];
    if (!next || next === UNSET_EFFORT || disabled || busy || next === value) return;
    setPending(next);
    try {
      await onCommit(next);
    } catch {
      // The parent reports the error and leaves its confirmed value unchanged.
    } finally {
      // Hosted changes put the response state in the session store before resolving.
      setPending(null);
      setSlow(false);
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || busy || activePointer.current !== null || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    activePointer.current = event.pointerId;
    track.current?.focus({ preventScroll: true });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is a convenience; the window-level pointerup is the safety net */
    }
    // Capture normally brings the release back to the track. This capture-phase listener is
    // the safety net for browsers where capture was refused or the pointer left before it applied.
    windowDragEnd.current = (e) => finishDrag(e.pointerId, e.clientX, e.type === "pointerup");
    window.addEventListener("pointerup", windowDragEnd.current, true);
    window.addEventListener("pointercancel", windowDragEnd.current, true);
    setDragPct(pctAt(event.clientX));
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointer.current !== event.pointerId) return;
    setDragPct(pctAt(event.clientX));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || busy) return;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(stops.length - 1, activeIndex + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, activeIndex - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = stops.length - 1;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (next !== activeIndex) void commit(next);
  };

  // The fill width, knob offset and gradient all follow the same position via CSS.
  const style = { "--rz-effort-pct": pct, "--rz-effort-tone": toneAt(pct) } as CSSProperties;

  return (
    <div className={`rz-effort-slider${dragPct !== null ? " dragging" : ""}${busy ? " busy" : ""}${hasSelection ? "" : " unset"}`} style={style}>
      <div className="rz-effort-slider-head">
        <span className="rz-effort-label">推理强度</span>
        <span className="rz-effort-slider-value">{slow ? "仍在应用…" : shownWithOrigin}</span>
      </div>
      <div
        ref={track}
        className="rz-effort-track"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="推理强度"
        aria-valuemin={0}
        aria-valuemax={stops.length - 1}
        aria-valuenow={Math.max(0, activeIndex)}
        aria-valuetext={announced}
        aria-disabled={disabled || busy || undefined}
        aria-busy={busy || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finishDrag(event.pointerId, event.clientX, true)}
        onPointerCancel={(event) => finishDrag(event.pointerId, event.clientX, false)}
        onLostPointerCapture={(event) => finishDrag(event.pointerId, event.clientX, false)}
        onKeyDown={onKeyDown}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="rz-effort-rail" ref={rail} aria-hidden="true">
          <div className="rz-effort-fill" />
          {stops.map((level, index) => (
            <span
              key={level}
              className={`rz-effort-tick${index <= activeIndex ? " reached" : ""}`}
              style={{ left: `${stops.length > 1 ? (index / (stops.length - 1)) * 100 : 0}%` }}
            />
          ))}
          <span className="rz-effort-knob" />
        </div>
      </div>
    </div>
  );
}
