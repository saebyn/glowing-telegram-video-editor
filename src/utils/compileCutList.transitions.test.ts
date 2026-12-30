import { assert, expect, it } from "vitest";
import type { ClipPlacement, PlacementTransition, VideoClip } from "@/types";
import { analyzeSequence } from "./compileCutList";

const rate = { numerator: 60, denominator: 1 };
function clip(id: string, frames: number): VideoClip {
  return {
    id,
    sourceId: id,
    sourceInFrame: 0,
    sourceOutFrame: frames,
    sourceFrameRate: rate,
    sourceDurationFrames: frames,
  };
}
function compile(clips: VideoClip[], placements: ClipPlacement[]) {
  return analyzeSequence(
    { tracks: [{ id: "main", label: "Main", placements }] },
    clips,
    Object.fromEntries(clips.map(({ id }) => [id, { s3Location: id }])),
    rate,
  );
}

const fade: PlacementTransition = { id: "blend", kind: "fade", durationFrames: 300 };
const dissolve: PlacementTransition = { ...fade, kind: "dissolve" };

// In all four edits A plays through frame 7199, B starts at 6900, and the last
// output frame is 8699. The placement boundary and owner can be different.
it.each([
  ["entry", 6900, undefined, fade],
  ["reveal", 7200, fade, undefined],
  ["incoming dissolve", 7050, undefined, dissolve],
  ["outgoing dissolve", 7050, dissolve, undefined],
] as const)("encodes the same 300-frame overlap for %s", (_, cut, transitionOut, transitionIn) => {
  const placements = [
    {
      id: "a",
      clipId: "a",
      sequenceStartFrame: 0,
      sourceOutOffsetFrames: cut - 7200,
      transitionOut,
    },
    {
      id: "b",
      clipId: "b",
      sequenceStartFrame: cut,
      sourceInOffsetFrames: cut - 6900,
      transitionIn,
    },
  ];
  const before = structuredClone(placements);
  const { result, durationFrames } = compile([clip("a", 7200), clip("b", 1800)], placements);
  expect(placements).toEqual(before);
  expect(durationFrames).toBe(8700);
  assert(result.ok);
  expect(result.cutList.inputMedia).toEqual([
    { s3Location: "a", sections: [{ startFrame: 0, endFrame: 7200 }] },
    { s3Location: "b", sections: [{ startFrame: 0, endFrame: 1800 }] },
  ]);
  expect(result.cutList.outputTrack).toEqual([
    { mediaIndex: 0, sectionIndex: 0 },
    { mediaIndex: 1, sectionIndex: 0, transitionIn: { type: "fade", duration: 300 } },
  ]);
});

it("extends only the outgoing use when repeating a recording", () => {
  const { result, durationFrames } = compile(
    [{ ...clip("clip", 1584), sourceDurationFrames: 1614 }],
    [
      { id: "first", clipId: "clip", sequenceStartFrame: 0 },
      {
        id: "second",
        clipId: "clip",
        sequenceStartFrame: 1584,
        transitionIn: { ...fade, durationFrames: 30 },
      },
    ],
  );
  assert(result.ok);
  expect(durationFrames).toBe(3168);
  expect(result.cutList.inputMedia[0].sections).toEqual([
    { startFrame: 0, endFrame: 1614 },
    { startFrame: 0, endFrame: 1584 },
  ]);
  expect(result.cutList.outputTrack[1]).toEqual({
    mediaIndex: 0,
    sectionIndex: 1,
    transitionIn: { type: "fade", duration: 30 },
  });
});

it("combines odd and even overlaps on the middle section without shifting the next cut", () => {
  const { result, durationFrames } = compile(
    [clip("a", 104), clip("b", 116), clip("c", 100)],
    [
      { id: "a", clipId: "a", sequenceStartFrame: 0, sourceOutOffsetFrames: -4 },
      {
        id: "b",
        clipId: "b",
        sequenceStartFrame: 100,
        sourceInOffsetFrames: 10,
        sourceOutOffsetFrames: -6,
        transitionIn: { ...dissolve, durationFrames: 7 },
      },
      {
        id: "c",
        clipId: "c",
        sequenceStartFrame: 200,
        transitionIn: { ...fade, id: "entry", durationFrames: 6 },
      },
      { id: "tail", clipId: "c", sequenceStartFrame: 300 },
    ],
  );
  assert(result.ok);
  const { inputMedia, outputTrack } = result.cutList;
  expect(inputMedia[1].sections).toEqual([{ startFrame: 7, endFrame: 116 }]);
  let end = 0;
  const starts = outputTrack.map(({ mediaIndex, sectionIndex, transitionIn }) => {
    const { startFrame, endFrame } = inputMedia[mediaIndex].sections[sectionIndex];
    const start = end - (transitionIn?.duration ?? 0);
    end = start + endFrame - startFrame;
    return start;
  });
  expect(starts).toEqual([0, 97, 200, 300]);
  expect(end).toBe(durationFrames);
  expect(end).toBe(400);
});

it.each([
  ["missing tail", 104, 5, dissolve, "unsupported-dissolve"],
  ["clipped dissolve", 105, 96, dissolve, "unsupported-dissolve"],
  ["missing head", 105, 4, dissolve, "unsupported-dissolve"],
  ["insufficient entry footage", 109, 0, fade, "fade-gap"],
] as const)("reports %s without shortening the blend", (_, available, start, transition, code) => {
  const { result } = compile(
    [clip("a", available), clip("b", 100)],
    [
      { id: "a", clipId: "a", sequenceStartFrame: 0, sourceOutOffsetFrames: 100 - available },
      {
        id: "b",
        clipId: "b",
        sequenceStartFrame: 100,
        sourceInOffsetFrames: start,
        transitionIn: { ...transition, durationFrames: 10 },
      },
    ],
  );
  expect(result).toEqual({ ok: false, issues: [{ code, transitionId: "blend" }] });
});

it("reports fades to and from missing media at the sequence boundaries", () => {
  const { result } = compile(
    [clip("a", 1000)],
    [
      {
        id: "a",
        clipId: "a",
        sequenceStartFrame: 0,
        transitionIn: fade,
        transitionOut: { ...fade, id: "out" },
      },
    ],
  );
  expect(result).toEqual({
    ok: false,
    issues: [
      { code: "fade-gap", transitionId: "blend" },
      { code: "fade-gap", transitionId: "out" },
    ],
  });
});

it("keeps a fade across a continuous split without moving the split's level points", () => {
  const placements = [
    { id: "lead", clipId: "a", sequenceStartFrame: 0, sourceOutOffsetFrames: -10 },
    {
      id: "first",
      clipId: "b",
      sequenceStartFrame: 20,
      sourceOutOffsetFrames: -27,
      transitionIn: { ...fade, durationFrames: 10 },
    },
    {
      id: "second",
      clipId: "b",
      sequenceStartFrame: 23,
      sourceInOffsetFrames: 3,
      outputLevel: [{ sourceFrameOffset: 5, volume: 0.45 }],
    },
  ];
  const { result, durationFrames } = compile([clip("a", 30), clip("b", 30)], placements);
  assert(result.ok);
  expect(durationFrames).toBe(50);
  expect(result.cutList.inputMedia[1].sections).toEqual([{ startFrame: 0, endFrame: 30 }]);
  expect(result.cutList.outputTrack[1].transitionIn).toEqual({ type: "fade", duration: 10 });
  expect(result.cutList.audioMixing?.[0].keyframes).toContainEqual({ frame: 25, volume: 0.45 });
});

it.each(["cover", "different source"])(
  "does not join across a %s inside a dissolve",
  (interruption) => {
    const cover = interruption === "cover";
    const opening = {
      id: "opening",
      clipId: cover ? "a" : "other",
      sequenceStartFrame: 0,
      sourceOutOffsetFrames: -11,
    };
    const { result } = analyzeSequence(
      {
        tracks: [
          { id: "top", label: "Top", placements: cover ? [opening] : [] },
          {
            id: "main",
            label: "Main",
            placements: [
              ...(cover ? [] : [opening]),
              {
                id: "a",
                clipId: "a",
                sequenceStartFrame: cover ? 0 : 9,
                sourceInOffsetFrames: cover ? 0 : 9,
                sourceOutOffsetFrames: -10,
              },
              {
                id: "b",
                clipId: "b",
                sequenceStartFrame: 10,
                sourceInOffsetFrames: 2,
                transitionIn: { ...dissolve, durationFrames: 4 },
              },
            ],
          },
        ],
      },
      [clip("a", 20), clip("b", 20), clip("other", 20)],
      { a: { s3Location: "" }, other: { s3Location: "" }, b: { s3Location: "" } },
      rate,
    );
    expect(result).toEqual({
      ok: false,
      issues: [{ code: "dissolve-interrupted", transitionId: "blend" }],
    });
  },
);
