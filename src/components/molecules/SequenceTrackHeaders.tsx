import { type PointerEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { SequenceTrack } from "@/types";
import {
  RemoveSequenceTrack,
  ToggleSequenceTrackLock,
} from "@/components/atoms/SequenceTrackActions";

export type SequenceTrackHeadersProps = {
  tracks: readonly Readonly<Pick<SequenceTrack, "id" | "label" | "locked" | "kind">>[];
  rulerHeight: number;
  rowHeight: number;
  reorderTrack?: (trackId: string, destinationTrackId: string) => void;
  removeTrack?: (trackId: string) => void;
  removableTrackIds: readonly string[];
  setTrackLocked?: (trackId: string, locked: boolean) => void;
};

type TrackDrag = { pointerId: number; id: string; origin: number };
type TrackPreview = { index: number; before: boolean };

export default function SequenceTrackHeaders({
  tracks,
  rulerHeight,
  rowHeight,
  reorderTrack,
  removeTrack,
  removableTrackIds,
  setTrackLocked,
}: SequenceTrackHeadersProps) {
  const editable =
    reorderTrack !== undefined && tracks.filter((track) => track.kind !== "overlay").length > 1;
  const drag = useRef<TrackDrag | null>(null);
  const [preview, setPreview] = useState<TrackPreview | null>(null);

  const cancel = useCallback(() => {
    drag.current = null;
    setPreview(null);
  }, []);

  useLayoutEffect(() => {
    if (drag.current) cancel();
  }, [tracks, editable, cancel]);

  useLayoutEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !drag.current) return;
      event.preventDefault();
      cancel();
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [cancel]);

  function proposedIndex(event: PointerEvent<HTMLDivElement>, origin: number) {
    const { left, right, top } = event.currentTarget.getBoundingClientRect();
    if (event.clientX < left || event.clientX >= right) return null;
    const index = Math.floor((event.clientY - top - rulerHeight) / rowHeight);
    return tracks[index] && tracks[index].kind !== "overlay" && index !== origin ? index : null;
  }

  function cancelPointer(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) cancel();
  }

  return (
    <div
      className="text-sm"
      onPointerMove={(event) => {
        const active = drag.current;
        if (active?.pointerId !== event.pointerId) return;
        const index = proposedIndex(event, active.origin);
        setPreview(index === null ? null : { index, before: index < active.origin });
      }}
      onPointerCancel={cancelPointer}
      onLostPointerCapture={cancelPointer}
      onPointerUp={(event) => {
        const active = drag.current;
        if (active?.pointerId !== event.pointerId) return;
        const index = proposedIndex(event, active.origin);
        cancel();
        // A scroll or layout change may move the row under a stationary pointer.
        if (index === null || index !== preview?.index) return;
        reorderTrack?.(active.id, tracks[index].id);
      }}
    >
      <div className="flex items-center px-3 font-semibold" style={{ height: rulerHeight }}>
        {!preview ? (
          "Tracks"
        ) : (
          <output className="text-xs text-sky-200">
            Position {preview.index + 1} of {tracks.length}
          </output>
        )}
      </div>
      {tracks.map((track, index) => (
        <div
          key={track.id}
          // A track header groups timeline controls, not form fields.
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
          role="group"
          aria-label={`Track: ${track.label}`}
          className={`relative flex items-center gap-1 border-t border-slate-600 pl-3 pr-1 ${
            setTrackLocked || removeTrack || track.locked ? "pb-6" : ""
          } ${track.kind === "overlay" ? "bg-emerald-950 text-emerald-100" : ""}`}
          style={{ height: rowHeight }}
        >
          {track.kind === "overlay" && (
            <svg
              className="size-4 shrink-0 text-emerald-300"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeLinejoin="round"
              strokeWidth="1.4"
            >
              <title>Overlay track · Picture only</title>
              <path d="M8 1.5 15 5 8 8.5 1 5zM1 8l7 3.5L15 8M1 11l7 3.5 7-3.5" />
            </svg>
          )}
          <span className="min-w-0 flex-1 wrap-anywhere">{track.label}</span>
          {editable && track.kind !== "overlay" && (
            <button
              type="button"
              aria-label={`Reorder track: ${track.label}`}
              title="Drag to reorder track"
              className="size-6 shrink-0 cursor-grab touch-none rounded text-slate-200 hover:bg-slate-700 active:cursor-grabbing"
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { pointerId: event.pointerId, id: track.id, origin: index };
              }}
            >
              <svg
                aria-hidden="true"
                className="mx-auto size-4"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M4 4h8M4 8h8M4 12h8" />
              </svg>
            </button>
          )}
          {preview?.index === index && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 z-10 h-1 bg-sky-300 ${
                preview.before ? "top-0" : "bottom-0"
              }`}
            />
          )}
          {removeTrack && removableTrackIds.includes(track.id) && (
            <RemoveSequenceTrack label={track.label} onRemove={() => removeTrack(track.id)} />
          )}
          <ToggleSequenceTrackLock
            label={track.label}
            locked={track.locked}
            onToggle={setTrackLocked && (() => setTrackLocked(track.id, !track.locked))}
          />
        </div>
      ))}
    </div>
  );
}
