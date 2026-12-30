import type { CutList } from "@saebyn/glowing-telegram-types";
import type {
  CutListResult,
  CutListSource,
  FrameRate,
  Sequence,
  SourcesById,
  VideoClip,
} from "@/types";
import { resolveOutputLevel } from "./outputLevel";
import { resolveCutListSpans } from "./sequenceTransitions";
import { resolveVisibleSequence, type ResolvedPlacement } from "./visibleSequence";

/** Compile fully covered edits at matching rates. */
export default function compileCutList(
  sequence: Sequence,
  clips: readonly VideoClip[],
  sources: SourcesById<CutListSource>,
  frameRate: FrameRate,
): CutListResult {
  return analyzeSequence(sequence, clips, sources, frameRate).result;
}

/** Resolve the session duration and current export result from the same layout. */
export function analyzeSequence(
  sequence: Sequence,
  clips: readonly VideoClip[],
  sources: SourcesById<CutListSource>,
  frameRate: FrameRate,
) {
  const resolved = resolveVisibleSequence(sequence, clips, sources, frameRate);
  const result = compileResolvedSequence(resolved);
  const outputLevel = resolved.layout
    ? resolveOutputLevel(sequence, clips, frameRate, resolved.layout)
    : undefined;
  if (result.ok && outputLevel?.points.some(({ volume }) => volume !== 1)) {
    // One post-mix curve applied equally to each channel, without downmixing.
    result.cutList.audioMixing = Array.from(
      { length: sequence.outputAudioChannels ?? 2 },
      (_, channel) => ({
        sourceChannel: channel,
        outputChannel: channel,
        keyframes: outputLevel.points.map(({ frame, volume }) => ({ frame, volume })),
      }),
    );
  }
  return {
    durationFrames: resolved.layout?.durationFrames ?? null,
    outputLevel,
    result,
  };
}

function compileResolvedSequence({
  issues,
  layout,
}: ReturnType<typeof resolveVisibleSequence>): CutListResult {
  const outputLayout = layout && resolveCutListSpans(layout);
  if (layout && outputLayout) {
    for (const gap of layout.gaps) issues.push({ code: "sequence-gap", ...gap });
    issues.push(...outputLayout.issues);
  }
  const [issue, ...otherIssues] = issues;
  if (issue) return { ok: false, issues: [issue, ...otherIssues] };
  if (!layout || !outputLayout?.sections.length)
    return { ok: false, issues: [{ code: "empty-sequence" }] };

  const inputMedia: CutList["inputMedia"] = [];
  function addSection(placement: ResolvedPlacement, startFrame: number, endFrame: number) {
    // Resolution reports any missing render reference before we construct the output.
    const s3Location = placement.s3Location!;
    let mediaIndex = inputMedia.findIndex((media) => media.s3Location === s3Location);
    if (mediaIndex === -1) {
      mediaIndex = inputMedia.length;
      inputMedia.push({ s3Location, sections: [] });
    }
    const { sections } = inputMedia[mediaIndex];
    const sectionIndex = sections.length;
    sections.push({ startFrame, endFrame });
    return { mediaIndex, sectionIndex };
  }
  const output = outputLayout.sections.map(({ start, end, placement, overlap }) => {
    const { sourceInFrame, sequenceStartFrame } = placement;
    return {
      ...addSection(
        placement,
        sourceInFrame + (start - sequenceStartFrame),
        sourceInFrame + (end - sequenceStartFrame),
      ),
      ...(overlap && { transitionIn: { type: "fade" as const, duration: overlap } }),
    };
  });
  const [first, ...rest] = output;
  const cutList: CutList = { version: "1.0.0", inputMedia, outputTrack: [first, ...rest] };
  // Overlays use absolute sequence starts, independent of any transition overlaps.
  if (layout.overlays.length) {
    cutList.overlayTracks = layout.overlays.map((placement) => ({
      ...addSection(placement, placement.sourceInFrame, placement.sourceOutFrame),
      startFrame: placement.sequenceStartFrame,
      type: placement.overlayType,
    }));
  }
  return {
    ok: true,
    cutList,
    issues: [],
  };
}
