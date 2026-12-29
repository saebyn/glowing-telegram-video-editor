import type { ClipPlacement, FrameRate, Sequence, VideoClip } from "@/types";
import { getPlacementSourceRange } from "./clipPlacements";
import { isValidFrameRate } from "./frames";
import { splitOutputLevel } from "./outputLevel";

function getSplitPoint(
  placement: ClipPlacement,
  clips: readonly VideoClip[],
  frameRate: FrameRate,
  playheadFrame: number,
) {
  if (!Number.isSafeInteger(playheadFrame)) return null;
  const clip = clips.find(({ id }) => id === placement.clipId);
  if (!clip) return null;

  const { sourceInFrame, sourceOutFrame, sourceFrameRate } = getPlacementSourceRange(
    clip,
    placement,
  );
  if (
    !isValidFrameRate(sourceFrameRate) ||
    BigInt(sourceFrameRate.numerator) * BigInt(frameRate.denominator) !==
      BigInt(frameRate.numerator) * BigInt(sourceFrameRate.denominator)
  ) {
    return null;
  }

  const leftFrames = playheadFrame - placement.sequenceStartFrame;
  const sourceSplitFrame = sourceInFrame + leftFrames;
  if (leftFrames <= 0 || sourceSplitFrame >= sourceOutFrame) return null;
  return { clip, sourceSplitFrame };
}

/** Check availability without allocating placement IDs. */
export function canSplitPlacementsAtPlayhead(
  sequence: Sequence,
  clips: readonly VideoClip[],
  frameRate: FrameRate,
  placementIds: readonly string[],
  playheadFrame: number,
): boolean {
  const targets = new Set(placementIds);
  return sequence.tracks.some(
    ({ locked, placements }) =>
      !locked &&
      placements.some(
        (placement) =>
          targets.has(placement.id) && getSplitPoint(placement, clips, frameRate, playheadFrame),
      ),
  );
}

/** Split the eligible targets in one edit, allocating an ID for each right half. */
export function splitPlacementsAtPlayhead(
  sequence: Sequence,
  clips: readonly VideoClip[],
  frameRate: FrameRate,
  placementIds: readonly string[],
  playheadFrame: number,
  allocatePlacementId: () => string,
): Sequence | null {
  const targets = new Set(placementIds);
  let didSplit = false;
  const tracks = sequence.tracks.map((track) => {
    if (track.locked) return track;
    const placements = track.placements.flatMap((placement) => {
      if (!targets.has(placement.id)) return [placement];
      const split = getSplitPoint(placement, clips, frameRate, playheadFrame);
      if (!split) return [placement];
      const { clip, sourceSplitFrame } = split;

      const { transitionIn, transitionOut, ...placementWithoutTransitions } = placement;
      const levels = placement.outputLevel?.length
        ? splitOutputLevel(placement.outputLevel, sourceSplitFrame - clip.sourceInFrame)
        : undefined;
      return [
        {
          ...placementWithoutTransitions,
          ...(levels && { outputLevel: levels.left }),
          sourceOutOffsetFrames: sourceSplitFrame - clip.sourceOutFrame,
          ...(transitionIn && { transitionIn }),
        },
        {
          ...placementWithoutTransitions,
          ...(levels && { outputLevel: levels.right }),
          id: allocatePlacementId(),
          sequenceStartFrame: playheadFrame,
          sourceInOffsetFrames: sourceSplitFrame - clip.sourceInFrame,
          ...(transitionOut && { transitionOut }),
        },
      ];
    });
    if (placements.length === track.placements.length) return track;
    didSplit = true;
    return { ...track, placements };
  });
  return didSplit ? { ...sequence, tracks } : null;
}
