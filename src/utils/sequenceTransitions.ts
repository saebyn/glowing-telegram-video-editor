import type {
  CutListIssue,
  FrameRate,
  Sequence,
  SequenceSource,
  SourcesById,
  VideoClip,
} from "@/types";
import { getSource } from "./sourcesById";
import { getDissolveWindow } from "./dissolveWindow";
import { hasPresentationTransitionConflict } from "./sequencePresentation";
import {
  resolveVisibleSequence,
  type ResolvedTransition,
  type ResolvedPlacement,
  type VisibleSpan,
} from "./visibleSequence";

function firstSpanEndingAfter(spans: readonly VisibleSpan[], frame: number) {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (spans[mid].end <= frame) low = mid + 1;
    else high = mid;
  }
  return low;
}

type TransitionOutputIssue = Extract<CutListIssue, { transitionId: string }>;

function getFadeContinuations(
  placements: readonly ResolvedPlacement[],
  owner: ResolvedPlacement,
  entry: boolean,
  start: number,
  end: number,
) {
  const pieces = new Set<ResolvedPlacement>();
  let edge = owner;
  while (entry ? edge.sequenceEndFrame < end : edge.sequenceStartFrame > start) {
    const join = entry ? edge.sequenceEndFrame : edge.sequenceStartFrame;
    const next = placements.find(
      (candidate) =>
        candidate.trackIndex === owner.trackIndex &&
        (entry ? candidate.sequenceStartFrame : candidate.sequenceEndFrame) === join &&
        candidate.sourceId === owner.sourceId &&
        sourceAt(candidate, join) === sourceAt(owner, join),
    );
    if (!next) break;
    pieces.add(next);
    edge = next;
  }
  return pieces;
}

type Layout = NonNullable<ReturnType<typeof resolveVisibleSequence>["layout"]>;
type BlendWindow = {
  transition: ResolvedTransition;
  cut: number;
  startFrame: number;
  endFrame: number;
};

function collectFades(
  { placements, spans, transitions }: Layout,
  windows: BlendWindow[],
  issues: TransitionOutputIssue[],
) {
  const claimedCuts = new Set<number>();
  for (const transition of transitions) {
    if (transition.kind !== "fade") continue;
    const { id, placement, edge, durationFrames } = transition;
    const entry = edge === "leading";
    const cut = transitionCut(transition);
    const startFrame = entry ? cut : cut - durationFrames;
    const endFrame = entry ? cut + durationFrames : cut;
    const pieces = getFadeContinuations(placements, placement, entry, startFrame, endFrame);
    let cursor = startFrame;
    let interrupted = false;
    for (
      let i = firstSpanEndingAfter(spans, startFrame);
      i < spans.length && spans[i].start < endFrame;
      i++
    ) {
      const span = spans[i];
      if (span.placement !== placement && !pieces.has(span.placement)) continue;
      if (span.start > cursor) interrupted = true;
      cursor = span.end;
    }
    if (cursor === startFrame) continue; // Fully covered.
    if (interrupted || cursor < endFrame)
      issues.push({ code: "fade-interrupted", transitionId: id });
    // Even a partially visible fade still claims its cut.
    if (claimedCuts.has(cut)) {
      issues.push({ code: "fade-overlap", transitionId: id });
    } else if (!interrupted && cursor >= endFrame) {
      windows.push({ transition, cut, startFrame, endFrame });
    }
    claimedCuts.add(cut);
  }
}

function visibleAt(spans: readonly VisibleSpan[], frame: number) {
  const span = spans[firstSpanEndingAfter(spans, frame)];
  return span && span.start <= frame ? span.placement : undefined;
}

function sourceAt(placement: ResolvedPlacement, frame: number) {
  return placement.sourceInFrame + (frame - placement.sequenceStartFrame);
}

function isContinuous(
  spans: readonly VisibleSpan[],
  placement: ResolvedPlacement | undefined,
  start: number,
  end: number,
) {
  if (start >= end) return true;
  let cursor = start;
  for (let i = firstSpanEndingAfter(spans, start); i < spans.length && spans[i].start < end; i++) {
    const span = spans[i];
    if (!placement || span.start > cursor) return false;
    // A higher track masks the blend even when it shows the same source frame.
    if (span.placement.trackIndex < placement.trackIndex) return false;
    // Render locations can be shared or empty. A continuous split follows the same source.
    if (
      span.placement.sourceMappingKnown &&
      placement.sourceMappingKnown &&
      (span.placement.sourceId !== placement.sourceId ||
        sourceAt(span.placement, cursor) !== sourceAt(placement, cursor))
    ) {
      return false;
    }
    cursor = span.end;
  }
  return !placement || cursor >= end;
}

function transitionCut({ edge, placement }: ResolvedTransition) {
  return edge === "leading" ? placement.sequenceStartFrame : placement.sequenceEndFrame;
}

function visibleFadeSpans(spans: readonly VisibleSpan[], fade: ResolvedTransition) {
  const cut = transitionCut(fade);
  const start = fade.edge === "leading" ? cut : cut - fade.durationFrames;
  const end = fade.edge === "leading" ? cut + fade.durationFrames : cut;
  return spans.flatMap((span) =>
    span.placement === fade.placement && span.start < end && span.end > start
      ? [{ startFrame: Math.max(span.start, start), endFrame: Math.min(span.end, end) }]
      : [],
  );
}

function resolveDissolve(
  spans: readonly VisibleSpan[],
  transitions: readonly ResolvedTransition[],
  transition: ResolvedTransition,
  sequenceDuration: number,
) {
  const { edge, placement, durationFrames, id } = transition;
  const cut = transitionCut(transition);
  const window = getDissolveWindow(cut, durationFrames, sequenceDuration);
  const outgoing = visibleAt(spans, cut - 1);
  const incoming = visibleAt(spans, cut);
  const ownerSide = edge === "leading" ? incoming : outgoing;
  const covered = !!ownerSide && ownerSide.trackIndex < placement.trackIndex;
  const interrupted =
    !covered &&
    (!isContinuous(spans, outgoing, window.startFrame, cut) ||
      !isContinuous(spans, incoming, cut, window.endFrame));
  const conflict =
    !covered &&
    transitions.some((other) => {
      if (other.id === id) return false;
      const entry = other.edge === "leading";
      const otherCut = transitionCut(other);
      const side = visibleAt(spans, entry ? otherCut : otherCut - 1);
      if (other.kind === "dissolve" && side && side.trackIndex < other.placement.trackIndex)
        return false;
      const otherWindows =
        other.kind === "dissolve"
          ? [getDissolveWindow(otherCut, other.durationFrames, sequenceDuration)]
          : visibleFadeSpans(spans, other);
      return otherWindows.some(
        ({ startFrame, endFrame }) =>
          cut === otherCut || (window.startFrame < endFrame && window.endFrame > startFrame),
      );
    });
  return {
    ...window,
    cut,
    covered,
    interrupted,
    conflict,
    outgoing,
    incoming,
  };
}

function sourceExtension(
  side: ResolvedPlacement,
  start: number,
  end: number,
  projectRate: FrameRate,
) {
  // This range uses whole native frame boundaries. Do not assume one source
  // frame per sequence frame when the rates differ.
  const sourceRate = side.sourceFrameRate;
  if (
    BigInt(sourceRate.numerator) * BigInt(projectRate.denominator) !==
    BigInt(projectRate.numerator) * BigInt(sourceRate.denominator)
  )
    return null;
  const startFrame = Math.max(0, sourceAt(side, start));
  const endFrame = Math.min(side.knownSourceEnd, sourceAt(side, end));
  return startFrame < endFrame ? { startFrame, endFrame } : null;
}

function dissolvePresentation(
  { outgoing, incoming, ...details }: ReturnType<typeof resolveDissolve>,
  sources: SourcesById<SequenceSource>,
  projectRate: FrameRate,
) {
  function missingContribution(side: ResolvedPlacement | undefined) {
    const mediaKind = side && getSource(sources, side.sourceId)?.mediaKind;
    return {
      picture: !side || mediaKind === "audio-only",
      audio: !side || mediaKind === "video-only",
    };
  }
  const { cut, startFrame, endFrame } = details;
  return {
    ...details,
    outgoingExtension: outgoing
      ? sourceExtension(outgoing, Math.max(cut, outgoing.sequenceEndFrame), endFrame, projectRate)
      : null,
    incomingExtension: incoming
      ? sourceExtension(
          incoming,
          startFrame,
          Math.min(cut, incoming.sequenceStartFrame),
          projectRate,
        )
      : null,
    missingOutgoing: !outgoing,
    missingIncoming: !incoming,
    outgoingFallback: missingContribution(outgoing),
    incomingFallback: missingContribution(incoming),
  };
}

export function getSequenceDissolves(
  sequence: Sequence,
  clips: readonly VideoClip[],
  sources: SourcesById<SequenceSource>,
  frameRate: FrameRate,
) {
  const details = new Map<string, ReturnType<typeof dissolvePresentation>>();
  if (
    !sequence.tracks.some(({ placements }) =>
      placements.some(
        ({ transitionIn, transitionOut }) =>
          transitionIn?.kind === "dissolve" || transitionOut?.kind === "dissolve",
      ),
    )
  )
    return details;
  const { layout } = resolveVisibleSequence(sequence, clips, sources, frameRate, true);
  if (layout) {
    for (const transition of layout.transitions) {
      if (transition.kind === "dissolve") {
        details.set(
          transition.id,
          dissolvePresentation(
            resolveDissolve(layout.spans, layout.transitions, transition, layout.durationFrames),
            sources,
            frameRate,
          ),
        );
      }
    }
  }
  return details;
}

export function hasTransitionAuthoringConflict(
  sequence: Sequence,
  clips: readonly VideoClip[],
  sources: SourcesById<SequenceSource>,
  frameRate: FrameRate,
  transitionId: string,
) {
  return hasPresentationTransitionConflict(sequence, clips, sources, frameRate, transitionId);
}

function collectDissolves(
  { spans, transitions, durationFrames }: Layout,
  windows: BlendWindow[],
  issues: TransitionOutputIssue[],
) {
  for (const transition of transitions) {
    if (transition.kind !== "dissolve") continue;
    const details = resolveDissolve(spans, transitions, transition, durationFrames);
    const { cut, startFrame, endFrame } = details;
    if (details.covered || startFrame === endFrame) continue;
    if (details.conflict) {
      issues.push({ code: "dissolve-conflict", transitionId: transition.id });
    } else if (details.interrupted) {
      issues.push({ code: "dissolve-interrupted", transitionId: transition.id });
    } else if (!details.incoming || !details.outgoing) {
      issues.push({ code: "dissolve-gap", transitionId: transition.id });
    } else {
      windows.push({ transition, cut, startFrame, endFrame });
    }
  }
}

type OutputSpan = VisibleSpan & { overlap?: number };

/** Expand only the exported sections. The original spans locate output-level points. */
export function resolveCutListSpans(layout: Layout): {
  sections: OutputSpan[];
  issues: TransitionOutputIssue[];
} {
  const issues: TransitionOutputIssue[] = [];
  if (!layout.transitions.length) return { sections: layout.spans, issues };
  const windows: BlendWindow[] = [];
  collectDissolves(layout, windows, issues);
  collectFades(layout, windows, issues);
  const { spans } = layout;
  const overlaps = new Map<number, BlendWindow>();
  const joins = new Set<number>();
  let previousEnd = 0;
  for (const window of windows.sort((a, b) => a.cut - b.cut)) {
    const { transition, cut, startFrame, endFrame } = window;
    const { id: transitionId, kind, durationFrames } = transition;
    if (startFrame < previousEnd) {
      issues.push({ code: kind === "fade" ? "fade-overlap" : "dissolve-conflict", transitionId });
      continue;
    }
    previousEnd = endFrame;
    const outgoing = visibleAt(spans, cut - 1);
    const incoming = visibleAt(spans, cut);
    // Missing footage needs black/silence. Clipping the window would change the blend phase.
    if (
      !outgoing ||
      !incoming ||
      endFrame - startFrame !== durationFrames ||
      sourceAt(outgoing, endFrame) > outgoing.knownSourceEnd ||
      sourceAt(incoming, startFrame) < 0
    ) {
      issues.push({ code: kind === "fade" ? "fade-gap" : "unsupported-dissolve", transitionId });
      continue;
    }
    overlaps.set(cut, window);
    // A continuous split inside either side must not break the two sections being blended.
    for (
      let i = firstSpanEndingAfter(spans, startFrame);
      i < spans.length && spans[i].end < endFrame;
      i++
    ) {
      if (spans[i].end !== cut) joins.add(spans[i].end);
    }
  }

  const sections: OutputSpan[] = [];
  for (const { start, end, placement } of spans) {
    const sectionEnd = overlaps.get(end)?.endFrame ?? end;
    if (joins.has(start)) {
      sections[sections.length - 1].end = sectionEnd;
      continue;
    }
    const overlap = overlaps.get(start);
    sections.push({
      placement,
      start: overlap?.startFrame ?? start,
      end: sectionEnd,
      overlap: overlap?.transition.durationFrames,
    });
  }
  return { sections, issues };
}
