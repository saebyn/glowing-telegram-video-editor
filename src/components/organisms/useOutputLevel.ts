import { useMemo, useState } from "react";
import type { FrameRate, OutputLevelEdit, Sequence, VideoClip } from "@/types";
import { editOutputLevel, resolveOutputLevel, type OutputLevelLayout } from "@/utils/outputLevel";
import type { LevelSelection, OutputLevelControls } from "./outputLevelControls";

interface Options {
  sequence: Sequence;
  clips: readonly VideoClip[];
  frameRate: FrameRate;
  enabled: boolean;
  committed?: OutputLevelLayout;
  snap: boolean;
  placementId?: string;
  onInspect: () => void;
  getWorkingSequence: () => Sequence;
  commitEdit: (next: Sequence) => void;
}

function selectionAfter(edit: OutputLevelEdit): LevelSelection | null {
  if (edit.kind === "remove") return null;
  if (edit.kind === "range") return { start: edit.start, end: edit.end };
  const frame = edit.kind === "point" ? (edit.toFrame ?? edit.frame) : edit.frame;
  return { start: frame, end: frame };
}

/** Drafts drive both the lane and preview. Only a completed gesture enters history. */
export function useOutputLevel({
  sequence,
  clips,
  frameRate,
  enabled,
  committed,
  snap,
  placementId,
  onInspect,
  getWorkingSequence,
  commitEdit,
}: Options) {
  const [visible, setVisible] = useState(false);
  const [bypassed, setBypassed] = useState(false);
  const [selected, setSelected] = useState<{ sequence: Sequence; selection: LevelSelection }>();
  const [draft, setDraft] = useState<{ base: Sequence; next: Sequence; edit: OutputLevelEdit }>();
  const open = visible && enabled;
  const active = open && draft?.base === sequence ? draft : undefined;
  const projection = useMemo(
    () => (active ? resolveOutputLevel(active.next, clips, frameRate) : committed),
    [active, committed, clips, frameRate],
  );
  const layout = open ? projection : undefined;
  const span = layout?.spans.find((item) => item.placementId === placementId);
  const requested = active
    ? selectionAfter(active.edit)
    : selected?.sequence === sequence
      ? selected.selection
      : span
        ? { start: span.start, end: span.end }
        : null;
  // With a slower source rate, several project frames can share one native
  // sample. Keep the Inspector on the handle that actually made it to the lane.
  let selection = requested;
  if (layout && requested && requested.start === requested.end) {
    let distance = Infinity;
    for (const point of layout.points) {
      const delta = Math.abs(point.frame - requested.start);
      if (point.derived || delta > distance) continue;
      distance = delta;
      selection = { start: point.frame, end: point.frame };
      if (!distance) break;
    }
  }
  function select(value: LevelSelection | null) {
    if (value) onInspect();
    setDraft(undefined);
    setSelected(value ? { sequence, selection: value } : undefined);
  }
  function apply(edit: OutputLevelEdit) {
    if (!open || getWorkingSequence() !== sequence) return null;
    return editOutputLevel(sequence, clips, frameRate, edit);
  }
  const controls: OutputLevelControls | undefined = layout
    ? {
        layout,
        selection,
        snap,
        bypassed,
        select,
        preview(edit) {
          const next = edit && apply(edit);
          setDraft(edit && next ? { base: sequence, next, edit } : undefined);
        },
        commit(edit) {
          setDraft(undefined);
          const next = apply(edit);
          if (!next) return;
          onInspect();
          const selection = selectionAfter(edit);
          setSelected(selection ? { sequence: next, selection } : undefined);
          commitEdit(next);
        },
      }
    : undefined;
  return {
    controls,
    select,
    toolbar: enabled
      ? {
          visible: open,
          bypassed,
          toggle: () => {
            if (!open) onInspect();
            setVisible(!open);
            setBypassed(false);
            select(null);
          },
          compare: () => setBypassed(!bypassed),
        }
      : undefined,
    preview: open && bypassed ? [] : projection?.points,
  };
}
