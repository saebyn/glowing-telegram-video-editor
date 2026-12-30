import { assert, expect, it } from "vitest";
import type { ClipPlacement, Sequence, SequenceTrack } from "@/types";
import compileCutList, { analyzeSequence } from "./compileCutList";
import { evaluatePlacementMove } from "./placementDrag";
import { getSequenceInputIssues } from "./sequenceInputIssues";

const rate = { numerator: 60, denominator: 1 };
function clip(id: string, frames: number) {
  return { id, sourceId: id, sourceInFrame: 0, sourceOutFrame: frames, sourceFrameRate: rate };
}
const clips = [clip("base", 5400), clip("iris", 30), clip("mark", 300)];
const sources = {
  base: { s3Location: "recording.mp4" },
  iris: { s3Location: "iris.mov", mediaKind: "video-only" },
  mark: { s3Location: "mark.mov", background: "colorkey" },
} as const;

function place(clipId: string, sequenceStartFrame: number): ClipPlacement {
  return { id: clipId + sequenceStartFrame, clipId, sequenceStartFrame };
}
const main: SequenceTrack = { id: "video", label: "Video", placements: [place("base", 0)] };
function overlay(...placements: ClipPlacement[]): SequenceTrack {
  return { id: "graphics", label: "Graphics", kind: "overlay", placements };
}
function compile(...tracks: SequenceTrack[]) {
  return compileCutList({ tracks }, clips, sources, rate);
}

it("exports a half-second intro and two timed marks without cutting the main picture", () => {
  const track = overlay(
    place("mark", 3600),
    { ...place("mark", 1800), sourceInOffsetFrames: 6, sourceOutOffsetFrames: -180 },
    place("iris", 0),
  );
  const result = compile(track, main);
  expect(result).toStrictEqual({
    ok: true,
    issues: [],
    cutList: {
      version: "1.0.0",
      inputMedia: [
        { s3Location: "recording.mp4", sections: [{ startFrame: 0, endFrame: 5400 }] },
        { s3Location: "iris.mov", sections: [{ startFrame: 0, endFrame: 30 }] },
        {
          s3Location: "mark.mov",
          sections: [
            { startFrame: 6, endFrame: 120 },
            { startFrame: 0, endFrame: 300 },
          ],
        },
      ],
      outputTrack: [{ mediaIndex: 0, sectionIndex: 0 }],
      overlayTracks: [
        { mediaIndex: 1, sectionIndex: 0, startFrame: 0, type: "alpha" },
        { mediaIndex: 2, sectionIndex: 0, startFrame: 1800, type: "colorkey" },
        { mediaIndex: 2, sectionIndex: 1, startFrame: 3600, type: "colorkey" },
      ],
    },
  });
  expect(compile(main, { ...track, locked: true })).toStrictEqual(result);
  expect(compile(overlay(), main)).toStrictEqual(compile(main));
});

it("keeps the authored overlay start during a dissolve without changing main gain or duration", () => {
  const cut: SequenceTrack = {
    ...main,
    placements: [
      { ...place("base", 0), sourceOutOffsetFrames: -5300 },
      {
        ...place("base", 100),
        sourceInOffsetFrames: 200,
        sourceOutOffsetFrames: -5100,
        transitionIn: { id: "join", kind: "dissolve", durationFrames: 9 },
        outputLevel: [{ sourceFrameOffset: 200, volume: 0.25 }],
      },
    ],
  };
  const track = overlay({
    ...place("base", 98),
    sourceOutOffsetFrames: -5200,
    transitionIn: { id: "dormant", kind: "fade", durationFrames: 20 },
    outputLevel: [{ sourceFrameOffset: 0, volume: 0 }],
  });
  const original = compile(cut);
  const { durationFrames, result } = analyzeSequence(
    { tracks: [track, cut] },
    clips,
    sources,
    rate,
  );
  assert(original.ok && result.ok);
  expect(durationFrames).toBe(200);
  expect(result.cutList.audioMixing).toEqual(original.cutList.audioMixing);
  expect(result.cutList.outputTrack).toEqual(original.cutList.outputTrack);
  expect(result.cutList.inputMedia).toEqual([
    {
      s3Location: "recording.mp4",
      sections: [...original.cutList.inputMedia[0].sections, { startFrame: 0, endFrame: 200 }],
    },
  ]);
  expect(result.cutList.overlayTracks).toEqual([
    { mediaIndex: 0, sectionIndex: 2, startFrame: 98, type: "alpha" },
  ]);
});

it("changes role on a cross-track move and restores ordinary placement behavior on return", () => {
  const mark = { ...place("mark", 60), outputLevel: [{ sourceFrameOffset: 0, volume: 0.5 }] };
  const initial: Sequence = {
    tracks: [overlay(), { id: "cutaway", label: "Cutaway", placements: [mark] }, main],
  };
  const before = compile(...initial.tracks);
  assert(before.ok);
  expect(before.cutList.overlayTracks).toBeUndefined();
  expect(before.cutList.outputTrack).toHaveLength(3);
  expect(before.cutList.audioMixing).toBeDefined();
  const move = evaluatePlacementMove(initial, clips, rate, mark.id, "graphics", 60);
  assert(move.kind === "move");
  const after = compile(...move.sequence.tracks);
  assert(after.ok);
  expect(after.cutList.outputTrack).toHaveLength(1);
  expect(after.cutList.audioMixing).toBeUndefined();
  expect(after.cutList.overlayTracks).toMatchObject([{ startFrame: 60, type: "colorkey" }]);
  const back = evaluatePlacementMove(move.sequence, clips, rate, mark.id, "cutaway", 60);
  assert(back.kind === "move");
  expect(back.sequence).toStrictEqual(initial);
  expect(compile(...back.sequence.tracks)).toStrictEqual(before);
});

it("enforces one overlay track and the same exclusive-end collision rules as video", () => {
  const two = analyzeSequence(
    { tracks: [overlay(), main, { ...overlay(), id: "second" }] },
    clips,
    sources,
    rate,
  );
  assert(!two.result.ok);
  expect(two.durationFrames).toBeNull();
  expect(getSequenceInputIssues(two.result.issues)).toEqual([{ code: "multiple-overlay-tracks" }]);
  expect(compile(overlay(place("iris", 0), place("mark", 29)), main)).toMatchObject({
    ok: false,
    issues: [{ code: "track-overlap", trackId: "graphics" }],
  });
  expect(compile(overlay(place("iris", 0), place("mark", 30)), main).ok).toBe(true);
});

it("cannot fill an empty sequence or a main-track gap with an overlay", () => {
  const intro = overlay(place("iris", 0));
  expect(compile(intro)).toEqual({ ok: false, issues: [{ code: "empty-sequence" }] });
  expect(compile(intro, { ...main, placements: [place("base", 30)] })).toEqual({
    ok: false,
    issues: [{ code: "sequence-gap", startFrame: 0, endFrame: 30 }],
  });
});

it("reports missing media, audio-only sources and rate mismatches on the overlay", () => {
  const sequence = { tracks: [overlay(place("iris", 0)), main] };
  expect(compileCutList(sequence, clips, { base: sources.base }, rate)).toMatchObject({
    ok: false,
    issues: [{ code: "missing-source", placementId: "iris0" }],
  });
  expect(
    compileCutList(
      sequence,
      clips,
      { ...sources, iris: { s3Location: "sound.mp3", mediaKind: "audio-only" } },
      rate,
    ),
  ).toMatchObject({
    ok: false,
    issues: [{ code: "audio-only-overlay", placementId: "iris0" }],
  });
  const mismatch = clips.map((c) =>
    c.id === "iris" ? { ...c, sourceFrameRate: { numerator: 30, denominator: 1 } } : c,
  );
  expect(compileCutList(sequence, mismatch, sources, rate)).toMatchObject({
    ok: false,
    issues: [{ code: "frame-rate-mismatch", placementId: "iris0" }],
  });
});
