import { dequal } from "dequal/lite";
import type {
  FrameRate,
  Sequence,
  SequenceEdit,
  SequenceSource,
  SourcesById,
  VideoClip,
} from "@/types";
import { transitionFields } from "./clipPlacements";
import { getTransitionDurationBounds } from "./placementTransition";
import { overlayFirst } from "./sequenceTracks";
import { hasTransitionAuthoringConflict } from "./sequenceTransitions";
import { resolveSequencePlacements } from "./visibleSequence";

function hasUniqueIds(sequence: Sequence) {
  const tracks = new Set<string>();
  const placements = new Set<string>();
  const transitions = new Set<string>();
  for (const track of sequence.tracks) {
    if (!track.id || tracks.has(track.id)) return false;
    tracks.add(track.id);
    for (const placement of track.placements) {
      if (!placement.id || placements.has(placement.id)) return false;
      placements.add(placement.id);
      for (const edge of [placement.transitionIn, placement.transitionOut]) {
        if (!edge) continue;
        if (!edge.id || transitions.has(edge.id)) return false;
        transitions.add(edge.id);
      }
    }
  }
  return true;
}

function respectsLocks(current: Sequence, next: Sequence) {
  for (const track of current.tracks) {
    if (!track.locked) continue;
    const target = next.tracks.find(({ id }) => id === track.id);
    // The normal track actions allow renaming, reordering and removing empty tracks.
    if (!target && !track.placements.length) continue;
    if (
      !target ||
      (track.kind ?? "video") !== (target.kind ?? "video") ||
      !dequal(track.placements, target.placements)
    )
      return false;
  }
  return true;
}

/** Validate the complete proposal before allowing any part of it into history. */
export function proposeSequenceEdit(
  current: Sequence,
  edit: SequenceEdit,
  {
    clips,
    sources,
    frameRate,
  }: {
    clips: readonly VideoClip[];
    sources: SourcesById<SequenceSource>;
    frameRate: FrameRate;
  },
): Sequence | null {
  // Isolate history from both mutations during the callback and later reuse of its result.
  const proposed = edit(structuredClone(current));
  if (!proposed || !Array.isArray(proposed.tracks)) return null;
  const next = overlayFirst(proposed);
  if (dequal(current, next) || !hasUniqueIds(next) || !respectsLocks(current, next)) return null;

  // As with Undo, gaps or unrenderable media are allowed on an editable timeline.
  const { geometry, issues } = resolveSequencePlacements(next, clips, sources, frameRate, true);
  if (!geometry || issues.some(({ code }) => code === "invalid-transition")) return null;

  // Apply the Inspector's rules to newly authored edges. Moving an existing
  // transition can make export unavailable without invalidating the move.
  const previous = new Map(
    current.tracks.flatMap((track) =>
      track.placements.map((placement) => [placement.id, placement] as const),
    ),
  );
  // Overlays can carry dormant transitions when moved from video, but do
  // not expose edges for authoring. They are absent from geometry.transitions.
  const overlay = next.tracks.find((track) => track.kind === "overlay");
  for (const placement of overlay?.placements ?? []) {
    const existing = previous.get(placement.id);
    for (const field of Object.values(transitionFields)) {
      if (placement[field] && !dequal(placement[field], existing?.[field])) return null;
    }
  }

  for (const { id, kind, durationFrames, edge, placement } of geometry.transitions) {
    const existing = previous.get(placement.placementId)?.[transitionFields[edge]];
    if (existing?.id === id && existing.kind === kind && existing.durationFrames === durationFrames)
      continue;
    const length = placement.sequenceEndFrame - placement.sequenceStartFrame;
    const bounds = getTransitionDurationBounds(kind, length);
    if (
      !bounds ||
      durationFrames < bounds.min ||
      (bounds.max !== undefined && durationFrames > bounds.max) ||
      hasTransitionAuthoringConflict(next, clips, sources, frameRate, id)
    )
      return null;
  }
  return structuredClone(next);
}
