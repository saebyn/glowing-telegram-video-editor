import { useRef } from "react";
import type { FrameRate, OutputLevelEdit } from "@/types";
import { formatTimecode } from "@/utils/frames";
import { outputGainAt, outputPointOwner } from "@/utils/outputLevel";
import {
  clampDb,
  dbToGain,
  formatGain,
  gainToDb,
  type OutputLevelControls,
} from "./outputLevelControls";

export interface OutputLevelInspectorProps {
  controls: OutputLevelControls;
  frameRate: FrameRate;
  playheadFrame: number;
}

const button = "rounded border px-2 py-1 text-sm disabled:opacity-50";
// Give the last 18 dB of travel most of the fader for finer adjustments around unity.
const position = (db: number) =>
  db >= -12 ? 40 + ((db + 12) * 10) / 3 : Math.max(0, ((db + 60) * 5) / 6);
const decibels = (pos: number) => clampDb(pos >= 40 ? -12 + (pos - 40) * 0.3 : -60 + pos * 1.2);

export default function OutputLevelInspector({
  controls,
  frameRate,
  playheadFrame,
}: OutputLevelInspectorProps) {
  const drag = useRef<{ edit?: OutputLevelEdit; cancelled?: boolean } | null>(null);
  const {
    layout: { spans, points },
    selection,
    commit,
    preview,
  } = controls;
  const current = outputPointOwner(controls.layout, playheadFrame);
  const hasPoint = points.some((p) => !p.derived && p.frame === playheadFrame);
  const { start, end } = selection ?? { start: 0, end: 0 };
  const last = Math.max(start, end - 1);
  const point = start === end;
  const selectedPoint = point ? points.find((p) => p.frame === start && !p.derived) : undefined;
  const selectedSpans = spans.filter((s) => s.start <= last && s.end > start);
  const locked = point
    ? !selectedPoint || selectedPoint.locked
    : !selectedSpans.length || selectedSpans.some((s) => s.locked);
  const volume = outputGainAt(points, (start + last) / 2);
  const db = gainToDb(volume);
  const muted =
    volume === 0 &&
    outputGainAt(points, start) === 0 &&
    outputGainAt(points, last) === 0 &&
    !points.some((p) => p.frame > start && p.frame < last && p.volume > 0);
  function change(volume: number | "mute" | "restore"): OutputLevelEdit {
    return point ? { kind: "point", frame: start, volume } : { kind: "range", start, end, volume };
  }
  function step(amount: number) {
    commit(change(dbToGain(clampDb(db === -Infinity ? -60 : db + amount))));
  }
  function cancel() {
    if (!drag.current) return;
    drag.current = null;
    preview(null);
  }
  return (
    <div className="space-y-3 text-sm">
      <h3 className="font-semibold">Output level</h3>
      {selection ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-1 rounded bg-slate-100 px-2 py-1 text-xs tabular-nums dark:bg-slate-900">
            {point && (
              <button
                type="button"
                className={button}
                aria-label="Move point one frame earlier"
                disabled={locked || start === 0 || points.some((p) => p.frame === start - 1)}
                onClick={() => commit({ kind: "point", frame: start, toFrame: start - 1 })}
              >
                −1f
              </button>
            )}
            <span>{formatTimecode(start, frameRate)}</span>
            {point ? (
              <button
                type="button"
                className={button}
                aria-label="Move point one frame later"
                disabled={
                  locked ||
                  start + 1 >= (spans.at(-1)?.end ?? 0) ||
                  points.some((p) => p.frame === start + 1)
                }
                onClick={() => commit({ kind: "point", frame: start, toFrame: start + 1 })}
              >
                +1f
              </button>
            ) : (
              <>
                <span>→</span>
                <span>{formatTimecode(end, frameRate)}</span>
              </>
            )}
          </div>
          <fieldset className="min-w-0 space-y-2" disabled={locked}>
            <div className="flex items-center justify-between">
              <button
                type="button"
                className={button}
                aria-label="Lower by 1 dB"
                disabled={db <= -60}
                onClick={() => step(-1)}
              >
                −
              </button>
              <strong className="text-xl text-teal-800 tabular-nums dark:text-teal-200">
                {formatGain(volume)}
              </strong>
              <button
                type="button"
                className={button}
                aria-label="Raise by 1 dB"
                disabled={db >= 6}
                onClick={() => step(1)}
              >
                +
              </button>
            </div>
            <div>
              <input
                type="range"
                aria-label="Output gain in dB"
                aria-valuetext={formatGain(volume)}
                className="block w-full cursor-pointer accent-teal-600 dark:accent-teal-300"
                min={0}
                max={100}
                step={0.01}
                value={position(db)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    if (drag.current) {
                      drag.current = { cancelled: true };
                      preview(null);
                    }
                    return;
                  }
                  if (
                    ![
                      "Home",
                      "End",
                      "ArrowLeft",
                      "ArrowRight",
                      "ArrowUp",
                      "ArrowDown",
                      "PageUp",
                      "PageDown",
                    ].includes(e.key)
                  )
                    return;
                  e.preventDefault();
                  if (e.key === "Home" || e.key === "End")
                    commit(change(dbToGain(e.key === "Home" ? -60 : 6)));
                  else
                    step(
                      (e.key.startsWith("Page") ? 6 : e.shiftKey ? 1 : 0.1) *
                        (["ArrowUp", "ArrowRight", "PageUp"].includes(e.key) ? 1 : -1),
                    );
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  drag.current = {};
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onChange={(e) => {
                  if (drag.current?.cancelled) return;
                  const edit = change(dbToGain(decibels(e.currentTarget.valueAsNumber)));
                  if (!drag.current) commit(edit);
                  else {
                    drag.current.edit = edit;
                    preview(edit);
                  }
                }}
                onPointerUp={() => {
                  const edit = drag.current?.edit;
                  drag.current = null;
                  if (edit) commit(edit);
                }}
                onPointerCancel={cancel}
                onLostPointerCapture={cancel}
                onBlur={cancel}
              />
              <div
                className="relative flex justify-between text-xs text-slate-600 dark:text-slate-300"
                aria-hidden="true"
              >
                <span>−60</span>
                <span className="absolute left-[40%] -translate-x-1/2">−12</span>
                <span className="absolute left-[79%]">0</span>
                <span>+6</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={button}
                onClick={() => commit(change(muted ? "restore" : "mute"))}
              >
                {muted ? "Unmute" : "Mute"}
              </button>
              <button type="button" className={button} onClick={() => commit(change(1))}>
                0 dB
              </button>
              {point && (
                <button
                  type="button"
                  className={button}
                  onClick={() => commit({ kind: "remove", frame: start })}
                >
                  Delete point
                </button>
              )}
            </div>
          </fieldset>
          {locked && <p>Choose a visible range on unlocked tracks.</p>}
        </>
      ) : (
        <p>Select a clip or drag across the lane to adjust a range. Double-click to add a point.</p>
      )}
      <button
        type="button"
        className={button}
        disabled={!current || current.locked || hasPoint}
        onClick={() => commit({ kind: "add", frame: playheadFrame })}
      >
        Add point at playhead
      </button>
      {controls.bypassed && <p>Previewing original audio. The output still uses your edits.</p>}
    </div>
  );
}
