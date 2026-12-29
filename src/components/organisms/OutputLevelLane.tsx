import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef } from "react";
import type { FrameRate, OutputLevelEdit, SequenceSource, SourcesById } from "@/types";
import { convertFrameOffset, formatTimecode, snapFrame } from "@/utils/frames";
import {
  type LevelPoint,
  type LevelSpan,
  outputGainAt,
  outputPointOwner,
} from "@/utils/outputLevel";
import { getSource } from "@/utils/sourcesById";
import {
  type OutputLevelControls,
  clampDb,
  dbToGain,
  formatGain,
  gainToDb,
} from "./outputLevelControls";

interface Props {
  controls: OutputLevelControls;
  sources: SourcesById<SequenceSource>;
  frameRate: FrameRate;
  playheadFrame: number;
  durationFrames: number;
  width: number;
  leftFrame: number;
  pixelsPerFrame: number;
  onSeek: (frame: number) => void;
}

const height = 196;
const marks = [6, 0, -6, -12, -24, -36, -60, -Infinity];

// Expand the area around unity for fine adjustments. Silence has its own detent.
function y(db: number) {
  if (db === -Infinity) return 181;
  if (db >= -12) return 14 + (6 - db) * 4.5;
  if (db >= -36) return 95 + (-12 - db) * 1.75;
  return 101 - Math.max(-60, db);
}

function volumeAtY(top: number) {
  if (top >= 172) return 0;
  const db = top <= 95 ? 6 - (top - 14) / 4.5 : top <= 137 ? -12 - (top - 95) / 1.75 : 101 - top;
  return dbToGain(clampDb(Math.round(db * 10) / 10));
}

// Only sample visible source ranges. Missing peaks leave the corresponding span blank.
function waveform(
  spans: readonly LevelSpan[],
  {
    sources,
    width,
    leftFrame,
    pixelsPerFrame,
    frameRate,
  }: Pick<Props, "sources" | "width" | "leftFrame" | "pixelsPerFrame" | "frameRate">,
) {
  const bars: string[] = [];
  for (const span of spans) {
    const source = getSource(sources, span.sourceId);
    const peaks = source?.waveformPeaks;
    const duration = source?.waveformDurationFrames;
    if (!peaks?.length || !duration || duration < 0) continue;
    const first = Math.max(0, (span.start - leftFrame) * pixelsPerFrame);
    const end = Math.min(width, (span.end - leftFrame) * pixelsPerFrame);
    const binAt = (x: number) => {
      const offset = Math.max(0, Math.floor(leftFrame + x / pixelsPerFrame) - span.start);
      const frame =
        span.sourceInFrame + convertFrameOffset(offset, frameRate, span.sourceFrameRate);
      return Math.floor((frame * peaks.length) / duration);
    };
    for (let x = first; x < end; x += 3) {
      const startBin = Math.max(0, binAt(x));
      const endBin = Math.min(peaks.length, Math.max(startBin + 1, binAt(Math.min(end, x + 3))));
      let peak = 0;
      for (let i = startBin; i < endBin; i++) peak = Math.max(peak, Math.abs(peaks[i]));
      const size = Math.round(Math.min(peak, 1) * 76);
      if (size) bars.push(`M${Math.round(x)} ${height / 2 - size}v${size * 2}`);
    }
  }
  return bars.join("");
}

type Handle = { point: LevelPoint; x: number; top: number; dx: number; dy: number };

function layoutHandles(
  points: readonly LevelPoint[],
  width: number,
  leftFrame: number,
  scale: number,
) {
  const handles: Handle[] = [];
  for (const point of points) {
    const x = (point.frame - leftFrame) * scale;
    if (point.derived || x < 0 || x > width) continue;
    const top = y(gainToDb(point.volume));
    // Two sides of a cut can be one frame apart and have identical gains.
    // Fan out the buttons and leave a leader at the precise time and level.
    const cx = Math.max(16, Math.min(x, width - 16));
    const cy = Math.max(16, Math.min(top, height - 16));
    let dx = cx - x;
    let dy = cy - top;
    search: for (const offsetX of [0, 32, -32, 64, -64]) {
      const px = cx + offsetX;
      if (px < 16 || px > width - 16) continue;
      for (const offsetY of [0, 6, -6, 16, -16, 24, -24, 32, -32, 64, -64, 96, -96]) {
        const py = cy + offsetY;
        if (py < 16 || py > height - 16) continue;
        let collision = false;
        for (let j = handles.length - 1; j >= 0; j--) {
          const prior = handles[j];
          if (prior.x < px - 112) break;
          if (Math.hypot(prior.x + prior.dx - px, prior.top + prior.dy - py) < 32) {
            collision = true;
            break;
          }
        }
        if (!collision) {
          dx = px - x;
          dy = py - top;
          break search;
        }
      }
    }
    handles.push({ point, x, top, dx, dy });
  }
  return handles;
}

function limitPoint(
  points: readonly LevelPoint[],
  frame: number,
  target: number,
  duration: number,
) {
  const left = points.findLast((p) => !p.derived && p.frame < frame);
  const right = points.find((p) => !p.derived && p.frame > frame);
  return Math.max(
    (left?.frame ?? -1) + 1,
    Math.min(Math.round(target), (right?.frame ?? duration) - 1),
  );
}

type Drag = {
  points: readonly LevelPoint[];
  pointerId: number;
  x: number;
  y: number;
  start: number;
  end: number;
  volume: number;
  kind: "point" | "range" | "select";
  selection: OutputLevelControls["selection"];
  moved: boolean;
  edit?: OutputLevelEdit;
};

type PointEdit = Extract<OutputLevelEdit, { kind: "point" }>;

export default function OutputLevelLane(props: Props) {
  const {
    width,
    leftFrame,
    pixelsPerFrame,
    durationFrames,
    playheadFrame,
    controls,
    sources,
    frameRate,
    onSeek,
  } = props;
  const {
    layout: { points, spans },
    selection,
    bypassed,
    select,
    preview,
    commit,
  } = controls;
  const drag = useRef<Drag | null>(null);
  const keyboard = useRef<PointEdit | null>(null);
  const pressedHandle = useRef(false);
  const plotWidth = Math.min(width, Math.max(0, (durationFrames - leftFrame) * pixelsPerFrame));
  const xAt = (frame: number) => (frame - leftFrame) * pixelsPerFrame;
  const handles = useMemo(
    () => layoutHandles(points, width, leftFrame, pixelsPerFrame),
    [points, width, leftFrame, pixelsPerFrame],
  );
  const peaks = useMemo(
    () => waveform(spans, { sources, width, leftFrame, pixelsPerFrame, frameRate }),
    [spans, sources, width, leftFrame, pixelsPerFrame, frameRate],
  );
  const curve = useMemo(() => {
    // Sample in screen space, including all knots even at sub-pixel spacing.
    // The render curve interpolates linear gain, while the display uses dB.
    const xs = new Set([0, plotWidth]);
    for (let x = 2; x < plotWidth; x += 2) xs.add(x);
    for (const { frame } of points) {
      const x = (frame - leftFrame) * pixelsPerFrame;
      if (x > 0 && x < plotWidth) xs.add(x);
    }
    return [...xs]
      .sort((a, b) => a - b)
      .map((x, index) => {
        const gain = outputGainAt(points, leftFrame + x / pixelsPerFrame);
        return `${index ? "L" : "M"}${x.toFixed(2)} ${y(gainToDb(gain)).toFixed(2)}`;
      })
      .join("");
  }, [points, leftFrame, pixelsPerFrame, plotWidth]);

  function cancel() {
    const gesture = drag.current;
    if (!gesture && !keyboard.current) return;
    drag.current = null;
    keyboard.current = null;
    preview(null);
    if (gesture) select(gesture.selection);
  }

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", cancel);
    };
  });

  function frameAt(x: number, snap: boolean) {
    if (snap && controls.snap) {
      let nearest: number | undefined;
      let distance = 8;
      for (const { start, end } of spans) {
        for (const edge of [start, end]) {
          const d = Math.abs(xAt(edge) - x);
          if (d < distance) {
            distance = d;
            nearest = edge;
          }
        }
      }
      if (nearest !== undefined) return nearest;
    }
    return snapFrame(leftFrame + x / pixelsPerFrame, durationFrames);
  }

  function startDrag(event: PointerEvent<HTMLFieldSetElement>) {
    if (
      drag.current ||
      keyboard.current ||
      event.button !== 0 ||
      !event.isPrimary ||
      !durationFrames
    )
      return;
    const button = (event.target as Element).closest<HTMLButtonElement>("[data-level-frame]");
    pressedHandle.current = !!button;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    if (!button && x > plotWidth) return;
    const frame = button ? Number(button.dataset.levelFrame) : frameAt(x, false);
    const volume = outputGainAt(points, frame);
    let start = frame;
    let end = frame;
    let kind: Drag["kind"] = "select";
    if (button) {
      if (button.disabled) return;
      kind = "point";
      button.focus({ preventScroll: true });
      select({ start, end });
    } else if (Math.abs(event.clientY - rect.top - y(gainToDb(volume))) <= 9) {
      const span = spans.find((s) => s.start <= frame && frame < s.end);
      if (!span || span.locked) return;
      kind = "range";
      if (selection && selection.start <= frame && frame < selection.end) {
        ({ start, end } = selection);
      } else {
        const i = points.findIndex((p) => p.frame > frame);
        const between =
          i > 0 &&
          points[i - 1].placementId === span.placementId &&
          points[i].placementId === span.placementId;
        start = between ? points[i - 1].frame : span.start;
        end = between ? points[i].frame + 1 : span.end;
        select({ start, end });
      }
    } else {
      start = end = frameAt(x, true);
    }
    drag.current = {
      points,
      pointerId: event.pointerId,
      kind,
      start,
      end,
      selection,
      moved: false,
      x: event.clientX,
      y: event.clientY,
      volume: outputGainAt(points, (start + Math.max(start, end - 1)) / 2),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLFieldSetElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const { kind, start, end, volume } = gesture;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) < (kind === "point" ? 1 : 3)) return;
    gesture.moved = true;
    if (kind === "select") {
      const current = frameAt(
        event.clientX - event.currentTarget.getBoundingClientRect().left,
        true,
      );
      select(
        current === start
          ? gesture.selection
          : { start: Math.min(start, current), end: Math.max(start, current) },
      );
      return;
    }
    // A handle may be offset from its anchor. Preserve the grab offset and
    // avoid snapping small changes back to the cut.
    const horizontal = kind === "point" && event.shiftKey && Math.abs(dx) >= Math.abs(dy);
    const vertical = kind === "point" && event.shiftKey && !horizontal;
    const gain = horizontal || !dy ? volume : volumeAtY(y(gainToDb(volume)) + dy);
    const toFrame =
      vertical || kind !== "point"
        ? start
        : limitPoint(gesture.points, start, start + dx / pixelsPerFrame, durationFrames);
    if (gain === volume && (kind !== "point" || toFrame === start)) {
      gesture.edit = undefined;
      preview(null);
      return;
    }
    const level = gain === 0 ? "mute" : gain;
    gesture.edit =
      kind === "point"
        ? { kind, frame: start, toFrame, ...(gain !== volume && { volume: level }) }
        : { kind, start, end, volume: level };
    preview(gesture.edit);
  }

  function cancelPointer(event: PointerEvent<HTMLFieldSetElement>) {
    if (event.pointerId === drag.current?.pointerId && event.target === event.currentTarget)
      cancel();
  }

  function endDrag(event: PointerEvent<HTMLFieldSetElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    drag.current = null;
    if (gesture.edit) commit(gesture.edit);
    else if (gesture.kind === "select" && !gesture.moved) onSeek(gesture.start);
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>, point: LevelPoint) {
    if (event.altKey || event.ctrlKey || event.metaKey || drag.current) return;
    const { key } = event;
    if (key === "Backspace" || key === "Delete") {
      event.preventDefault();
      if (!event.repeat) commit({ kind: "remove", frame: point.frame });
      return;
    }
    if (!key.startsWith("Arrow")) return;
    event.preventDefault();
    const edit: PointEdit = { kind: "point", frame: point.frame, ...keyboard.current };
    const step = event.shiftKey ? 10 : 1;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      edit.toFrame = limitPoint(
        points,
        point.frame,
        (edit.toFrame ?? edit.frame) + (key === "ArrowLeft" ? -step : step),
        durationFrames,
      );
      if (edit.toFrame === point.frame && !keyboard.current) return;
    } else {
      const db = gainToDb(typeof edit.volume === "number" ? edit.volume : point.volume);
      const next =
        db === -Infinity
          ? key === "ArrowUp"
            ? -60
            : -Infinity
          : clampDb(Math.round(db * 10 + (key === "ArrowUp" ? step : -step)) / 10);
      edit.volume = dbToGain(next);
    }
    keyboard.current = edit;
    preview({ ...edit });
  }

  const cuts = useMemo(
    () =>
      [...new Set(spans.flatMap(({ start, end }) => [start, end]))].filter(
        (f) =>
          f > 0 && f < durationFrames && f >= leftFrame && f <= leftFrame + width / pixelsPerFrame,
      ),
    [spans, durationFrames, leftFrame, width, pixelsPerFrame],
  );
  const playheadX = xAt(playheadFrame);
  const selected = selection && selection.end > selection.start ? selection : null;
  const color = bypassed ? "#94a3b8" : "#67f5cc";

  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] border-t border-slate-600 bg-slate-800 text-slate-100">
      <div className="relative flex items-center pl-3 text-sm font-semibold">
        <span>
          Output
          <br />
          level
        </span>
        {marks.map((db) => (
          <span
            key={db}
            className="absolute right-2 -translate-y-1/2 text-[11px] font-normal text-slate-300"
            style={{ top: y(db) }}
          >
            {db === -Infinity ? "−∞" : db > 0 ? "+" + db : db}
          </span>
        ))}
      </div>
      <fieldset
        className="relative min-w-0 touch-none overflow-clip bg-slate-900 select-none"
        aria-label="Output level envelope"
        style={{ height }}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onLostPointerCapture={cancelPointer}
        onPointerCancel={cancelPointer}
        onDoubleClickCapture={(event) => {
          if (pressedHandle.current || (event.target as Element).closest("button")) return;
          const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
          if (x < 0 || x >= plotWidth) return;
          const frame = Math.min(durationFrames - 1, frameAt(x, false));
          const owner = outputPointOwner(controls.layout, frame);
          if (owner && !owner.locked) commit({ kind: "add", frame });
        }}
      >
        <svg
          width="100%"
          height={height}
          aria-hidden="true"
          className="absolute inset-0 cursor-crosshair"
        >
          <path stroke="#56778f" strokeWidth="2" opacity=".8" d={peaks} />
          {selected && (
            <rect
              x={xAt(selected.start)}
              width={(selected.end - selected.start) * pixelsPerFrame}
              height={height}
              fill="#48efc0"
              fillOpacity=".09"
            />
          )}
          {marks.map((db) => (
            <line
              key={db}
              x1="0"
              x2="100%"
              y1={y(db)}
              y2={y(db)}
              stroke="#bfdbfe"
              strokeOpacity={db === 0 ? ".55" : ".12"}
              strokeDasharray={db === 0 ? "4 3" : undefined}
            />
          ))}
          {cuts.map((f) => (
            <line
              key={f}
              x1={xAt(f)}
              x2={xAt(f)}
              y2={height}
              stroke="#cbd5e1"
              strokeDasharray="3 4"
              opacity=".4"
            />
          ))}
          <path d={curve} fill="none" stroke={color} strokeWidth="2.5" />
          <path
            d={curve}
            fill="none"
            stroke="transparent"
            strokeWidth="18"
            className="cursor-ns-resize"
          />
          {playheadX >= 0 && playheadX <= width && (
            <line
              x1={playheadX}
              x2={playheadX}
              y2={height}
              stroke="#5297ff"
              className="pointer-events-none"
            />
          )}
          {handles.map(({ point, x, top, dx, dy }) =>
            dx || dy ? (
              <g key={point.frame} stroke={color}>
                <line x1={x} x2={x + dx} y1={top} y2={top + dy} strokeWidth="1.5" />
                <circle cx={x} cy={top} r="2" fill={color} />
              </g>
            ) : null,
          )}
        </svg>
        {handles.map(({ point, x, top, dx, dy }, index) => {
          const active =
            selection?.start === point.frame || (selected && selected.end - 1 === point.frame);
          const name = `Level point at ${formatTimecode(point.frame, frameRate)}, ${formatGain(point.volume)}`;
          return (
            <button
              type="button"
              key={index}
              data-level-frame={point.frame}
              className="group absolute z-[1] grid size-8 -translate-1/2 cursor-grab place-items-center rounded-full outline-amber-300 hover:z-10 focus-visible:z-10 focus-visible:outline-2 active:cursor-grabbing disabled:cursor-not-allowed"
              style={{ left: x + dx, top: top + dy, color }}
              aria-label={name}
              title={name + " · Drag or use arrow keys"}
              aria-pressed={!!active}
              disabled={point.locked}
              onClick={(event) => {
                if (!event.detail) select({ start: point.frame, end: point.frame });
              }}
              onKeyDown={(event) => keyDown(event, point)}
              onKeyUp={(event) => {
                const edit = keyboard.current;
                if (!edit || !event.key.startsWith("Arrow")) return;
                keyboard.current = null;
                commit(edit);
              }}
              onBlur={() => {
                if (keyboard.current) cancel();
              }}
            >
              <span className="pointer-events-none size-4 rounded-full border-[3px] bg-slate-900 shadow-[0_0_0_2px_#0f172a] group-hover:bg-white group-aria-pressed:bg-current group-aria-pressed:ring-2 group-aria-pressed:ring-white group-disabled:opacity-60" />
            </button>
          );
        })}
        {selected && xAt(selected.start) < width && xAt(selected.end) > 0 && (
          <span
            className="pointer-events-none absolute -translate-x-1/2 rounded border bg-slate-900 px-2 py-0.5 text-xs font-semibold whitespace-nowrap"
            style={{
              left: Math.max(38, Math.min(width - 38, xAt((selected.start + selected.end) / 2))),
              top: 4,
              color,
            }}
          >
            {formatGain(outputGainAt(points, (selected.start + selected.end - 1) / 2))}
          </span>
        )}
      </fieldset>
    </div>
  );
}
