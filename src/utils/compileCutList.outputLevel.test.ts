import { assert, expect, it } from "vitest";
import type { ClipPlacement, Sequence } from "@/types";
import compileCutList from "./compileCutList";

const rate = { numerator: 30_000, denominator: 1001 };
const clips = [
  {
    id: "clip",
    sourceId: "source",
    sourceFrameRate: rate,
    sourceInFrame: 100,
    sourceOutFrame: 130,
  },
];
const sources = { source: { s3Location: "source.mp4" } };
const first: ClipPlacement = {
  id: "first",
  clipId: "clip",
  sequenceStartFrame: 0,
  transitionOut: { id: "fade", kind: "fade", durationFrames: 4 },
};
const second: ClipPlacement = {
  id: "second",
  clipId: "clip",
  sequenceStartFrame: 30,
  sourceInOffsetFrames: 5,
  outputLevel: [
    { sourceFrameOffset: 5, volume: 1 },
    { sourceFrameOffset: 10, volume: 1.5 },
    { sourceFrameOffset: 20, volume: 0, unmutedVolume: 0.75 },
    { sourceFrameOffset: 29, volume: 0, unmutedVolume: 1 },
  ],
};

function compile(placement: ClipPlacement, outputAudioChannels?: number) {
  const sequence: Sequence = {
    outputAudioChannels,
    tracks: [{ id: "main", label: "Main", placements: [first, placement] }],
  };
  return compileCutList(sequence, clips, sources, rate);
}

it.each([undefined, 1, 4])(
  "keeps levels on their output frames through a reveal fade with %s configured channels",
  (channels) => {
    const result = compile(second, channels);
    assert(result.ok);
    expect(result.cutList.inputMedia[0].sections).toStrictEqual([
      { startFrame: 100, endFrame: 130 },
      { startFrame: 101, endFrame: 130 },
    ]);
    expect(result.cutList.outputTrack[1].transitionIn).toEqual({ type: "fade", duration: 4 });
    const routes = result.cutList.audioMixing!;
    expect(routes).toHaveLength(channels ?? 2);
    for (const [channel, route] of routes.entries()) {
      expect(route).toStrictEqual({
        sourceChannel: channel,
        outputChannel: channel,
        keyframes: [
          { frame: 29, volume: 1 },
          { frame: 30, volume: 1 },
          { frame: 35, volume: 1.5 },
          { frame: 45, volume: 0 },
          { frame: 54, volume: 0 },
        ],
      });
    }
  },
);

it("omits identity mixing when every point has unity gain", () => {
  const result = compile({ ...second, outputLevel: [{ sourceFrameOffset: 8, volume: 1 }] });
  assert(result.ok);
  expect(result.cutList).not.toHaveProperty("audioMixing");
});

it.each([0, 1.5, 65, Infinity])("rejects an invalid channel count of %s", (channels) => {
  expect(compile(second, channels)).toEqual({
    ok: false,
    issues: [{ code: "invalid-output-channels" }],
  });
});

it.each(
  [
    [{ sourceFrameOffset: 5.5, volume: 1 }],
    [{ sourceFrameOffset: 5, volume: -1 }],
    [{ sourceFrameOffset: 5, volume: NaN }],
    [{ sourceFrameOffset: 5, volume: 0, unmutedVolume: Infinity }],
    [
      { sourceFrameOffset: 5, volume: 1 },
      { sourceFrameOffset: 5, volume: 0 },
    ],
    [
      { sourceFrameOffset: 5, volume: 1 },
      { sourceFrameOffset: -1, volume: 0 },
    ],
  ].map((outputLevel) => ({ outputLevel })),
)("reports invalid placement points $outputLevel", ({ outputLevel }) => {
  expect(compile({ ...second, outputLevel })).toEqual({
    ok: false,
    issues: [{ code: "invalid-output-level", placementId: second.id }],
  });
});
