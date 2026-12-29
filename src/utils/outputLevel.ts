import type {
  ClipPlacement,
  FrameRate,
  OutputLevelEdit,
  OutputLevelPoint,
  Sequence,
  VideoClip,
} from "@/types";
import { convertFrameOffset, secondsToFrame } from "./frames";
import { resolveVisibleSequence } from "./visibleSequence";

type Sample = { frame: number; volume: number };

export type LevelPoint = Sample & {
  placementId: string;
  locked: boolean;
  sourceFrameOffset?: number;
  unmutedVolume?: number;
  /** A sample at a trim or reveal, not an authored control. */
  derived?: boolean;
};

export type LevelSpan = {
  start: number;
  end: number;
  placementId: string;
  locked: boolean;
  sourceId: string;
  sourceInFrame: number;
  sourceFrameRate: FrameRate;
};

export type OutputLevelLayout = {
  points: readonly LevelPoint[];
  spans: readonly LevelSpan[];
};

/** Linear amplitude between points, holding the first and last values outside. */
export function outputGainAt(points: readonly Sample[], frame: number): number {
  if (!points.length) return 1;
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (points[mid].frame <= frame) lo = mid + 1;
    else hi = mid;
  }
  if (!lo) return points[0].volume;
  const left = points[lo - 1],
    right = points[lo];
  if (!right) return left.volume;
  return (
    left.volume + (right.volume - left.volume) * ((frame - left.frame) / (right.frame - left.frame))
  );
}

function sourceOffset(placement: ClipPlacement, from: FrameRate, to: FrameRate, frame: number) {
  return (
    (placement.sourceInOffsetFrames ?? 0) +
    convertFrameOffset(frame - placement.sequenceStartFrame, from, to)
  );
}

/** Keep ownership in source time. Clipping a ramp for output never writes into a neighbor. */
export function resolveOutputLevel(
  sequence: Sequence,
  clips: readonly VideoClip[],
  frameRate: FrameRate,
  layout = resolveVisibleSequence(sequence, clips, {}, frameRate, true).layout,
): OutputLevelLayout {
  if (!layout) return { points: [], spans: [] };

  const placements = new Map(
    sequence.tracks.flatMap((t) => t.placements.map((p) => [p.id, p] as const)),
  );
  const spans: LevelSpan[] = [];
  const projected = layout.spans.map(({ start, end, placement }) => {
    const { placementId, sourceFrameRate, sequenceStartFrame, sequenceEndFrame, sourceId } =
      placement;
    const locked = !!sequence.tracks[placement.trackIndex].locked;
    const item = placements.get(placementId)!;
    spans.push({
      start,
      end,
      placementId,
      locked,
      sourceId,
      sourceFrameRate,
      sourceInFrame:
        placement.sourceInFrame +
        convertFrameOffset(start - sequenceStartFrame, frameRate, sourceFrameRate),
    });
    const curve = (item.outputLevel ?? []).map((point) => ({
      ...point,
      placementId,
      locked,
      frame:
        sequenceStartFrame +
        convertFrameOffset(
          point.sourceFrameOffset - (item.sourceInOffsetFrames ?? 0),
          sourceFrameRate,
          frameRate,
        ),
    }));
    const visible = curve.filter((p) => p.frame >= start && p.frame < end);
    return { curve, visible, sequenceStartFrame, sequenceEndFrame };
  });
  if (!projected.some((p) => p.curve.length)) return { points: [], spans };

  const points = new Map<number, LevelPoint>();
  for (const { visible } of projected) {
    for (const point of visible) points.set(point.frame, point);
  }
  // A return may extend into the next untouched interval, never past another
  // placement's own edit, across a gap, or through a covering track.
  projected.forEach(({ curve, sequenceStartFrame, sequenceEndFrame }, i) => {
    const { start, end } = spans[i];
    for (const point of curve) {
      const leading =
        point.extension === "leading" && point.frame < start && start === sequenceStartFrame;
      const trailing =
        point.extension === "trailing" && point.frame >= end && end === sequenceEndFrame;
      if (!leading && !trailing) continue;
      // A trim that hides the ramp's inner point also hides its return.
      if (curve.some((key) => !key.extension && (leading ? key.frame < start : key.frame >= end)))
        continue;
      const neighbor = leading ? i - 1 : i + 1;
      const span = spans[neighbor];
      if (!span || point.frame < span.start || point.frame >= span.end) continue;
      if (leading ? span.end !== start : span.start !== end) continue;
      const keys = projected[neighbor].visible;
      if (
        keys.length &&
        (leading ? keys.at(-1)!.frame >= point.frame : keys[0].frame <= point.frame)
      )
        continue;
      if (!points.has(point.frame)) points.set(point.frame, point);
    }
  });
  // Sample the original curve at an exposed boundary. A hidden edit must not
  // leak into covering footage or restart at the reveal.
  projected.forEach(({ curve, sequenceStartFrame, sequenceEndFrame }, i) => {
    const { start, end, placementId, locked } = spans[i];
    const sample = (frame: number) => {
      if (!points.has(frame))
        points.set(frame, {
          frame,
          placementId,
          locked,
          volume: outputGainAt(curve, frame),
          derived: true,
        });
    };
    if (
      start !== sequenceStartFrame ||
      curve.some((p) => p.frame < start && points.get(p.frame) !== p)
    )
      sample(start);
    if (end !== sequenceEndFrame || curve.some((p) => p.frame >= end && points.get(p.frame) !== p))
      sample(end - 1);
    if (curve.length === 0) {
      const prev = projected[i - 1],
        next = projected[i + 1];
      if (
        prev?.curve.length &&
        !prev.curve.some((p) => p.frame >= start && points.get(p.frame) === p)
      )
        sample(start);
      if (next?.curve.length && !next.curve.some((p) => p.frame < end && points.get(p.frame) === p))
        sample(end - 1);
    }
  });
  return { spans, points: [...points.values()].sort((a, b) => a.frame - b.frame) };
}

type Adjustment = number | "mute" | "restore";

function adjusted(point: OutputLevelPoint, volume: Adjustment): OutputLevelPoint {
  const { unmutedVolume, ...rest } = point;
  if (volume === "mute")
    return { ...rest, volume: 0, unmutedVolume: unmutedVolume ?? point.volume };
  if (volume === "restore") return { ...rest, volume: unmutedVolume ?? (point.volume || 1) };
  return { ...rest, volume };
}

/** Sample in native offsets so a split or mute preserves the original ramp, even when muted. */
function sourceSample(keys: readonly OutputLevelPoint[], offset: number): OutputLevelPoint {
  const existing = keys.find((k) => k.sourceFrameOffset === offset);
  if (existing) return existing;
  const curve = keys.map((p) => ({ frame: p.sourceFrameOffset, volume: p.volume }));
  const volume = outputGainAt(curve, offset);
  if (!keys.some((p) => p.unmutedVolume !== undefined))
    return { sourceFrameOffset: offset, volume };
  const unmuted = keys.map((p) => ({
    frame: p.sourceFrameOffset,
    volume: p.unmutedVolume ?? p.volume,
  }));
  const previous = outputGainAt(unmuted, offset);
  return {
    sourceFrameOffset: offset,
    volume,
    ...(previous !== volume && { unmutedVolume: previous }),
  };
}

/** Split at a native offset. Both new edges keep their interpolated values. */
export function splitOutputLevel(keys: readonly OutputLevelPoint[], cut: number) {
  const left = keys.filter((p) => p.sourceFrameOffset < cut);
  const right = keys.filter((p) => p.sourceFrameOffset >= cut);
  if (left.at(-1)?.sourceFrameOffset !== cut - 1) left.push(sourceSample(keys, cut - 1));
  if (right[0]?.sourceFrameOffset !== cut) right.unshift(sourceSample(keys, cut));
  return { left, right };
}

function levelRange(
  keys: readonly OutputLevelPoint[],
  first: number,
  last: number,
  start: number,
  end: number,
  ramp: number,
  volume: Adjustment,
) {
  const sample = (offset: number) => sourceSample(keys, offset);
  const before = keys.filter((p) => p.sourceFrameOffset < first);
  const after = keys.filter((p) => p.sourceFrameOffset > last);
  // Store both returns even at the ends of the sequence. Moving an isolated
  // placement between two others must not change their levels.
  if (first === start && !before.length) {
    before.push({ sourceFrameOffset: first - ramp, volume: 1, extension: "leading" });
  } else if (
    first > start &&
    !keys.some((p) => p.sourceFrameOffset === first) &&
    (!before.length || before.at(-1)!.sourceFrameOffset < first - ramp)
  ) {
    before.push(sample(Math.max(start, first - ramp)));
  }
  if (last === end && !after.length) {
    after.unshift({ sourceFrameOffset: last + ramp, volume: 1, extension: "trailing" });
  } else if (
    last < end &&
    !keys.some((p) => p.sourceFrameOffset === last) &&
    (!after.length || after[0].sourceFrameOffset > last + ramp)
  ) {
    after.unshift(sample(Math.min(end, last + ramp)));
  }
  const inside =
    typeof volume === "number"
      ? []
      : keys
          .filter((p) => p.sourceFrameOffset > first && p.sourceFrameOffset < last)
          .map((p) => adjusted(p, volume));
  return [
    ...before,
    adjusted(sample(first), volume),
    ...inside,
    ...(last > first ? [adjusted(sample(last), volume)] : []),
    ...after,
  ];
}

/**
 * A point inserted on a ramp belongs to the same placement as its endpoints,
 * even when the return extends across a cut. A reveal sample breaks that link.
 */
export function outputPointOwner({ spans, points }: OutputLevelLayout, frame: number) {
  const span = spans.find((s) => s.start <= frame && frame < s.end);
  if (!span) return undefined;
  const i = points.findIndex((p) => p.frame >= frame);
  const right = points[i];
  if (!right || right.derived) return span;
  if (right.frame === frame) return right;
  const left = points[i - 1];
  return left && !left.derived && left.placementId === right.placementId ? left : span;
}

/** Apply a gesture atomically to just the contributing placements. */
export function editOutputLevel(
  sequence: Sequence,
  clips: readonly VideoClip[],
  frameRate: FrameRate,
  edit: OutputLevelEdit,
): Sequence | null {
  const { spans, points } = resolveOutputLevel(sequence, clips, frameRate);
  const duration = spans.at(-1)?.end ?? 0;
  const valid = (f: number) => Number.isSafeInteger(f) && f >= 0 && f < duration;
  if (
    "volume" in edit &&
    typeof edit.volume === "number" &&
    (!Number.isFinite(edit.volume) || edit.volume < 0)
  )
    return null;
  const placements = new Map(
    sequence.tracks.flatMap((t) => t.placements.map((p) => [p.id, p] as const)),
  );
  const updates = new Map<string, readonly OutputLevelPoint[]>();
  let moved: { placementId: string; offset: number } | undefined;
  if (edit.kind === "range") {
    if (!valid(edit.start) || !valid(edit.end - 1) || edit.start >= edit.end) return null;
    for (const span of spans) {
      if (span.end <= edit.start || span.start >= edit.end) continue;
      if (span.locked) return null;
      const placement = placements.get(span.placementId)!;
      const rate = span.sourceFrameRate;
      const offset = (f: number) => sourceOffset(placement, frameRate, rate, f);
      const keys = updates.get(placement.id) ?? placement.outputLevel ?? [];
      const clip = clips.find((c) => c.id === placement.clipId)!;
      const start = placement.sourceInOffsetFrames ?? 0;
      const end =
        clip.sourceOutFrame + (placement.sourceOutOffsetFrames ?? 0) - clip.sourceInFrame - 1;
      updates.set(
        placement.id,
        levelRange(
          keys,
          Math.min(end, offset(Math.max(span.start, edit.start))),
          Math.min(end, offset(Math.min(span.end, edit.end) - 1)),
          start,
          end,
          Math.max(1, secondsToFrame(1 / 3, rate)),
          edit.volume,
        ),
      );
    }
  } else {
    if (!valid(edit.frame)) return null;
    const point = points.find((p) => p.frame === edit.frame && !p.derived);
    if (edit.kind === "add" ? point : !point) return null;
    const target = edit.kind === "point" ? (edit.toFrame ?? edit.frame) : edit.frame;
    if (!valid(target)) return null;
    if (
      target !== edit.frame &&
      points.some(
        (p) =>
          !p.derived &&
          p !== point &&
          p.frame >= Math.min(target, edit.frame) &&
          p.frame <= Math.max(target, edit.frame),
      )
    )
      return null;
    const span = spans.find((s) => s.start <= target && target < s.end);
    const owner = point ?? outputPointOwner({ spans, points }, target);
    if (!span || !owner || owner.locked) return null;
    const placement = placements.get(owner.placementId)!;
    const clip = clips.find((c) => c.id === placement.clipId)!;
    const rate = clip.sourceFrameRate;
    const keys = (placement.outputLevel ?? []).filter(
      (k) => k.sourceFrameOffset !== point?.sourceFrameOffset,
    );
    if (edit.kind !== "remove") {
      const first = placement.sourceInOffsetFrames ?? 0;
      const last =
        clip.sourceOutFrame + (placement.sourceOutOffsetFrames ?? 0) - clip.sourceInFrame - 1;
      // At a slower native rate the last project frame may round to the
      // exclusive source out. Keep an in-clip gesture on the final sample.
      const requested = sourceOffset(placement, frameRate, rate, target);
      const offset =
        point && target === edit.frame
          ? point.sourceFrameOffset!
          : span.placementId === placement.id
            ? Math.min(last, requested)
            : requested;
      if (target !== edit.frame) moved = { placementId: placement.id, offset };
      if (!Number.isSafeInteger(offset) || keys.some((k) => k.sourceFrameOffset === offset))
        return null;
      const key: OutputLevelPoint = {
        sourceFrameOffset: offset,
        volume: point?.volume ?? outputGainAt(points, target),
        ...(point?.unmutedVolume !== undefined && { unmutedVolume: point.unmutedVolume }),
        ...(offset < first
          ? { extension: "leading" }
          : offset > last
            ? { extension: "trailing" }
            : {}),
      };
      const next =
        edit.kind === "point" && edit.volume !== undefined ? adjusted(key, edit.volume) : key;
      if (
        point &&
        next.volume !== point.volume &&
        next.volume !== 1 &&
        offset >= first &&
        offset <= last
      ) {
        const ramp = Math.max(1, secondsToFrame(1 / 3, rate));
        if (!keys.some((p) => p.sourceFrameOffset < offset))
          keys.push({
            sourceFrameOffset: offset === first ? offset - ramp : Math.max(first, offset - ramp),
            volume: 1,
            ...(offset === first && { extension: "leading" }),
          });
        if (!keys.some((p) => p.sourceFrameOffset > offset))
          keys.push({
            sourceFrameOffset: offset === last ? offset + ramp : Math.min(last, offset + ramp),
            volume: 1,
            ...(offset === last && { extension: "trailing" }),
          });
      }
      keys.push(next);
      keys.sort((a, b) => a.sourceFrameOffset - b.sourceFrameOffset);
    }
    updates.set(placement.id, keys);
  }
  if (!updates.size) return null;
  const nextSequence = {
    ...sequence,
    tracks: sequence.tracks.map((track) => ({
      ...track,
      placements: track.placements.map((p) => {
        const keys = updates.get(p.id);
        if (!keys) return p;
        if (keys.length) return { ...p, outputLevel: keys };
        const { outputLevel: _, ...rest } = p;
        return rest;
      }),
    })),
  };
  // Don't lose a moved point behind a covering placement or a more distant cut.
  if (moved) {
    const { placementId, offset } = moved;
    const visible = resolveOutputLevel(nextSequence, clips, frameRate).points;
    if (!visible.some((p) => p.placementId === placementId && p.sourceFrameOffset === offset))
      return null;
  }
  return nextSequence;
}
