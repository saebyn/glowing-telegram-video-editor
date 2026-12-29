import { expect, it } from "vitest";
import type { ClipPlacement, OutputLevelEdit, Sequence, VideoClip } from "@/types";
import { editOutputLevel, outputGainAt, resolveOutputLevel } from "./outputLevel";
import { copyPlacements, duplicatePlacements, pastePlacements } from "./placementCopies";
import { evaluatePlacementMove } from "./placementDrag";
import { splitPlacementsAtPlayhead } from "./splitPlacement";
import { applyLeadingTrim, applyTrailingTrim } from "./trimPlacement";

const rate = { numerator: 60, denominator: 1 };
const clip: VideoClip = {
  id: "clip",
  sourceId: "recording",
  sourceFrameRate: rate,
  sourceInFrame: 100,
  sourceOutFrame: 340,
};
const clips = [clip];
const placement = (id: string, sequenceStartFrame: number): ClipPlacement => ({
  id,
  sequenceStartFrame,
  clipId: clip.id,
});
const track = (...placements: ClipPlacement[]) => ({ id: "main", label: "Main", placements });
const initial: Sequence = {
  tracks: [track(placement("A", 0), placement("B", 240), placement("C", 480))],
};
const edit = (sequence: Sequence, action: OutputLevelEdit) =>
  editOutputLevel(sequence, clips, rate, action)!;
const range = (
  start: number,
  end: number,
  volume: number | "mute" | "restore",
): OutputLevelEdit => ({ kind: "range", start, end, volume });
const levels = (seq: Sequence) => resolveOutputLevel(seq, clips, rate);
const at = (seq: Sequence, frame: number) => outputGainAt(levels(seq).points, frame);
function reorder(seq: Sequence, order: string): Sequence {
  // Park the group beyond the edit, then use real placement moves to put
  // each clip back in the requested order. The placement array stays unsorted.
  const parked = evaluatePlacementMove(seq, clips, rate, "A", "main", 720, [...order]);
  if (parked.kind !== "move") throw new Error("Expected to park placements");
  return [...order].reduce((current, id, index) => {
    const result = evaluatePlacementMove(current, clips, rate, id, "main", index * 240);
    if (result.kind !== "move") throw new Error("Expected to move " + id);
    return result.sequence;
  }, parked.sequence);
}

it("keeps untouched output implicit and interpolates linear amplitudes", () => {
  expect(levels(initial).points).toEqual([]);
  expect(at(initial, 40)).toBe(1);
  const points = [
    { frame: 10, volume: 0 },
    { frame: 30, volume: 1.5 },
  ];
  expect([0, 15, 20, 30, 35].map((f) => outputGainAt(points, f))).toEqual([
    0, 0.375, 0.75, 1.5, 1.5,
  ]);
});

it("keeps independent corrections on repeated placements in all six orders", () => {
  const orders = ["ABC", "ACB", "BAC", "BCA", "CAB", "CBA"];
  for (const order of orders) {
    for (const untouched of [true, false]) {
      let sequence = edit(initial, range(0, 240, 0.7));
      sequence = edit(sequence, range(240, 480, 0.4));
      if (!untouched) sequence = edit(sequence, range(480, 720, 1.2));
      const moved = reorder(sequence, order);
      const expected = new Map([
        ["A", 0.7],
        ["B", 0.4],
        ["C", untouched ? 1 : 1.2],
      ]);
      for (const [i, id] of Array.from(order).entries()) {
        for (const frame of [21, 119.5, 218])
          expect(at(moved, i * 240 + frame)).toBeCloseTo(expected.get(id)!);
      }
      expect(moved.tracks[0].placements.find((p) => p.id === "A")?.outputLevel).toStrictEqual(
        sequence.tracks[0].placements[0].outputLevel,
      );
    }
  }
  expect(initial.tracks[0].placements.every((p) => !p.outputLevel)).toBe(true);
});

it("applies across cuts atomically, clips overlapping ramps and restores the original mute envelope after a move", () => {
  const corrected = edit(initial, range(120, 550, 0.5));
  expect([60, 180, 239, 240, 479, 480, 515, 610].map((f) => at(corrected, f))).toEqual([
    1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1,
  ]);
  const muted = edit(corrected, range(0, 240, "mute"));
  expect(at(muted, 60)).toBe(0);
  expect(at(muted, 180)).toBe(0);
  expect(muted.tracks[0].placements[1]).toBe(corrected.tracks[0].placements[1]);
  const restored = edit(reorder(muted, "BCA"), range(480, 720, "restore"));
  expect(at(restored, 540)).toBe(1);
  expect(at(restored, 660)).toBe(0.5);
  expect(at(corrected, 60)).toBe(1);
});

it("keeps every visible ramp attached while points cross a cut", () => {
  const correction = edit(initial, range(240, 480, 0.5));
  expect(levels(correction).points.map((p) => p.frame)).toEqual([220, 240, 479, 499]);
  const moved = edit(correction, { kind: "point", frame: 240, toFrame: 231, volume: 0.25 });
  expect(levels(moved).points.find((p) => p.frame === 231)).toMatchObject({
    placementId: "B",
    volume: 0.25,
    sourceFrameOffset: -9,
  });
  expect(moved.tracks[0].placements[0]).toBe(initial.tracks[0].placements[0]);
  const later = reorder(moved, "ACB");
  expect(at(later, 471)).toBe(0.25);
  expect(at(later, 600)).toBeCloseTo(0.25 + (0.25 * (600 - 471)) / (719 - 471));
  expect(at(reorder(later, "ABC"), 231)).toBe(0.25);
});

it("clips a return with its trimmed endpoint, including after the gap closes", () => {
  const correction = edit(initial, range(240, 480, 0.5));
  const trimmed = applyLeadingTrim(correction, clips, rate, "B", 180)!;
  const adjacent = reorder(trimmed, "ABC");
  expect(at(adjacent, 239)).toBe(1);
  expect(at(adjacent, 240)).toBe(0.5);
  expect(levels(adjacent).points.some((point) => point.frame === 140)).toBe(false);
  expect(levels(applyLeadingTrim(trimmed, clips, rate, "B", 100)!)).toEqual(levels(correction));
});

it.each([
  { start: 0, frame: 245, owner: "A", extension: "trailing", offset: 245 },
  { start: 480, frame: 473, owner: "C", extension: "leading", offset: -7 },
])(
  "inserts on a $extension ramp without changing the next use of the same clip",
  ({ start, frame, owner, extension, offset }) => {
    const muted = edit(initial, range(start, start + 240, "mute"));
    const added = edit(muted, { kind: "add", frame });
    expect(added.tracks[0].placements[1]).toBe(initial.tracks[0].placements[1]);
    expect(added.tracks[0].placements.find((p) => p.id === owner)?.outputLevel).toContainEqual({
      sourceFrameOffset: offset,
      extension,
      volume: at(muted, frame),
    });
    const before = levels(muted).points,
      after = levels(added).points;
    for (let i = 0; i < 720; i++)
      expect(outputGainAt(after, i)).toBeCloseTo(outputGainAt(before, i));
    expect(at(added, 360)).toBe(1);
    expect(edit(added, { kind: "remove", frame })).toEqual(muted);
  },
);

it("uses the ramp owner's lock for adding, editing and removing points across a cut", () => {
  const seq = {
    tracks: [track(placement("A", 0)), { ...track(placement("B", 240)), id: "other" }],
  };
  const muted = edit(seq, range(0, 240, "mute"));
  const [a, b] = muted.tracks;
  const lockedReceiver = { tracks: [a, { ...b, locked: true }] };
  expect(at(lockedReceiver, 245)).toBeCloseTo(at(muted, 245));
  const inserted = edit(lockedReceiver, { kind: "add", frame: 245 });
  const adjusted = edit(inserted, { kind: "point", frame: 259, toFrame: 260, volume: 0.8 });
  expect(at(adjusted, 260)).toBe(0.8);
  expect(edit(adjusted, { kind: "remove", frame: 245 }).tracks[1].placements[0]).toBe(
    b.placements[0],
  );
  expect(edit(lockedReceiver, { kind: "add", frame: 300 })).toBeNull();
  const lockedOwner = { tracks: [{ ...a, locked: true }, b] };
  expect(edit(lockedOwner, { kind: "add", frame: 245 })).toBeNull();
  expect(edit(lockedOwner, { kind: "point", frame: 259, volume: 0.8 })).toBeNull();
  expect(edit(lockedOwner, { kind: "remove", frame: 259 })).toBeNull();
});

it("adds a free point, bounds its gain with returns and supports removal", () => {
  const add = edit(initial, { kind: "add", frame: 350 });
  const change = edit(add, { kind: "point", frame: 350, volume: 0.25 });
  expect([40, 330, 340, 350, 370, 580].map((f) => at(change, f))).toEqual([
    1, 1, 0.625, 0.25, 1, 1,
  ]);
  const mute = edit(change, { kind: "point", frame: 350, volume: "mute" });
  expect(at(mute, 350)).toBe(0);
  expect(at(edit(mute, { kind: "point", frame: 350, volume: "restore" }), 350)).toBe(0.25);
  expect(at(edit(change, { kind: "remove", frame: 350 }), 350)).toBe(1);
  expect(edit(add, { kind: "remove", frame: 350 })).toEqual(initial);
});

const sloped: Sequence = {
  tracks: [
    track({
      ...placement("a", 0),
      outputLevel: [
        { sourceFrameOffset: 0, volume: 0 },
        { sourceFrameOffset: 200, volume: 1 },
      ],
    }),
  ],
};
it("retains source alignment through occlusion and resumes at the revealed frame", () => {
  const overlay = { ...placement("b", 60), sourceOutOffsetFrames: -160 };
  const seq: Sequence = { tracks: [{ ...track(overlay), id: "top" }, ...sloped.tracks] };
  expect(levels(seq).spans.map((s) => [s.start, s.end, s.placementId, s.sourceInFrame])).toEqual([
    [0, 60, "a", 100],
    [60, 140, "b", 100],
    [140, 240, "a", 240],
  ]);
  expect(at(seq, 59)).toBeCloseTo(0.295);
  expect(at(seq, 60)).toBe(1);
  expect(at(seq, 139)).toBe(1);
  expect(at(seq, 140)).toBeCloseTo(0.7);
  const added = edit(seq, { kind: "add", frame: 90 });
  expect(added.tracks[1].placements[0]).toBe(sloped.tracks[0].placements[0]);
  expect(added.tracks[0].placements[0].outputLevel).toEqual([{ sourceFrameOffset: 30, volume: 1 }]);
  const top = edit(seq, range(70, 110, 0.25));
  expect(top.tracks[1].placements[0]).toBe(sloped.tracks[0].placements[0]);
  expect(at(top, 85)).toBe(0.25);
  expect(at(top, 140)).toBeCloseTo(0.7);
});

it("preserves interpolated samples on split, leading and trailing trims", () => {
  const half = splitPlacementsAtPlayhead(sloped, clips, rate, ["a"], 120, () => "other")!;
  for (const frame of [0, 25, 119, 120, 180, 200, 239])
    expect(at(half, frame)).toBeCloseTo(at(sloped, frame));
  const changed = edit(half, range(120, 240, 0.3));
  expect(at(changed, 60)).toBeCloseTo(0.3);
  expect(at(changed, 178)).toBeCloseTo(0.3);
  const clipped = applyLeadingTrim(sloped, clips, rate, "a", 155)!;
  const short = applyTrailingTrim(clipped, clips, rate, "a", 270)!;
  expect(at(short, 55)).toBeCloseTo(0.275);
  expect(at(short, 169)).toBeCloseTo(0.845);
  expect(short.tracks[0].placements[0].outputLevel).toEqual(
    sloped.tracks[0].placements[0].outputLevel,
  );
});

it("restores a muted sloping curve independently on each side of a split", () => {
  const muted = edit(sloped, range(0, 240, "mute"));
  const half = splitPlacementsAtPlayhead(muted, clips, rate, ["a"], 120, () => "other")!;
  const restored = edit(half, range(120, 240, "restore"));
  expect(at(restored, 119)).toBe(0);
  expect(at(restored, 120)).toBeCloseTo(0.6);
  expect(at(restored, 180)).toBeCloseTo(0.9);
  const both = edit(restored, range(0, 120, "restore"));
  expect(at(both, 0)).toBe(0);
  expect(at(both, 119)).toBeCloseTo(0.595);
});

it("duplicates independently and rebases clipboard offsets if the clip pool is retrimmed", () => {
  const duplicated = duplicatePlacements(sloped, clips, rate, ["a"])!;
  const changed = edit(duplicated, range(240, 480, 0.75));
  expect(at(changed, 100)).toBeCloseTo(0.5);
  expect(at(changed, 340)).toBeCloseTo(0.75);
  const copied = copyPlacements(sloped, clips, rate, ["a"]);
  const pool = [{ ...clip, sourceInFrame: 130 }];
  const pasted = pastePlacements({ tracks: [track()] }, pool, rate, copied, {
    trackId: "main",
    sequenceFrame: 0,
  })!;
  expect(outputGainAt(resolveOutputLevel(pasted, pool, rate).points, 100)).toBeCloseTo(0.5);
});

it("converts project frames to signed native offsets, including negative trims", () => {
  const pool = [{ ...clip, sourceFrameRate: { numerator: 30, denominator: 1 } }];
  const extended = { tracks: [track({ ...placement("p", 20), sourceInOffsetFrames: -30 })] };
  const added = editOutputLevel(extended, pool, rate, { kind: "add", frame: 50 })!;
  expect(added.tracks[0].placements[0].outputLevel).toEqual([
    { sourceFrameOffset: -15, volume: 1 },
  ]);
  expect(resolveOutputLevel(added, pool, rate).points[0].frame).toBe(50);
  const last = editOutputLevel(added, pool, rate, { kind: "point", frame: 50, toFrame: 559 })!;
  expect(resolveOutputLevel(last, pool, rate).points[0]).toMatchObject({
    frame: 558,
    sourceFrameOffset: 239,
  });
});

it("rejects locked, invalid, missing and gap-only edits without mutating the input", () => {
  const locked: Sequence = {
    tracks: [{ ...track(placement("lock", 240)), locked: true, id: "locked" }, ...initial.tracks],
  };
  expect(edit(locked, range(160, 295, 0.5))).toBeNull();
  expect(edit(locked, { kind: "add", frame: 360 })).toBeNull();
  const gap = { tracks: [track(placement("a", 30))] };
  expect(edit(gap, range(0, 20, 0.4))).toBeNull();
  expect(edit(gap, { kind: "add", frame: 4 })).toBeNull();
  for (const action of [
    range(20, 20, 1),
    range(0, 20, -1),
    range(20, 40, Infinity),
    range(0, 40.5, 1),
    range(-1, 40, 1),
    range(0, 721, 1),
  ])
    expect(edit(initial, action)).toBeNull();
  expect(edit(initial, { kind: "remove", frame: 42 })).toBeNull();
  expect(edit(initial, { kind: "point", frame: 72, volume: 0.3 })).toBeNull();
});
