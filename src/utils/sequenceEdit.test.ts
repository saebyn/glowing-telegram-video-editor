import { expect, test } from "vitest";
import type { ClipPlacement, Sequence, SequenceTrack } from "@/types";
import { proposeSequenceEdit } from "./sequenceEdit";

const frameRate = { numerator: 60, denominator: 1 };
const inputs = {
  frameRate,
  sources: {},
  clips: [
    {
      id: "sample",
      sourceId: "footage",
      sourceFrameRate: frameRate,
      sourceInFrame: 0,
      sourceOutFrame: 60,
      sourceDurationFrames: 120,
    },
  ],
};
const opening = { id: "first", clipId: "sample", sequenceStartFrame: 0 };
const closing = { ...opening, id: "last", sequenceStartFrame: 60 };
const fade = { id: "entry", kind: "fade", durationFrames: 10 } as const;
const track = { id: "video", label: "Program", placements: [opening] };
const graphics: SequenceTrack = {
  id: "titles",
  kind: "overlay",
  label: "Titles",
  placements: [{ ...opening, id: "title" }],
};
const current = { tracks: [track] };

function request(next: Sequence, before: Sequence = current) {
  return proposeSequenceEdit(before, () => next, inputs);
}

test("normalizes overlays and compares the resulting edit by value", () => {
  const next = { tracks: [track, graphics] };
  const normalized = { tracks: [graphics, track] };
  expect(request(next)).toStrictEqual(normalized);
  expect(request(next, normalized)).toBeNull();
  expect(request(structuredClone(current))).toBeNull();
});

test("neither cancelled edits nor changes to a retained proposal can mutate history", () => {
  const before = structuredClone(current);
  expect(
    proposeSequenceEdit(
      before,
      (draft) => {
        draft.tracks[0].placements[0].sequenceStartFrame = 90;
        return null;
      },
      inputs,
    ),
  ).toBeNull();
  expect(before).toStrictEqual(current);
  const next = structuredClone({ tracks: [track, graphics] });
  const accepted = request(next, before);
  next.tracks[0].label = "later";
  next.tracks[1].placements[0].sequenceStartFrame = 100;
  expect(accepted).toStrictEqual({ tracks: [graphics, track] });
});

test("checks identities across tracks and keeps source, track and placement IDs independent", () => {
  expect(request({ tracks: [track, { ...graphics, id: track.id }] })).toBeNull();
  expect(request({ tracks: [track, { ...graphics, placements: [opening] }] })).toBeNull();
  expect(
    request({
      tracks: [
        { ...track, placements: [{ ...opening, transitionIn: fade }] },
        { ...graphics, placements: [{ ...closing, transitionOut: fade }] },
      ],
    }),
  ).toBeNull();
  const other = { ...graphics, id: opening.id, placements: [{ ...closing, id: opening.clipId }] };
  expect(request({ tracks: [track, other] })).toStrictEqual({ tracks: [other, track] });
});

test("reuses the frame, gain, clip and track constraints of the editor", () => {
  const invalid: ClipPlacement[] = [
    { ...closing, clipId: "unavailable" },
    { ...closing, sourceInOffsetFrames: -1 },
    { ...closing, sourceOutOffsetFrames: 61 },
    { ...closing, sequenceStartFrame: 59 },
    { ...closing, sequenceStartFrame: 60.5 },
    { ...closing, outputLevel: [{ sourceFrameOffset: 0, volume: -1 }] },
  ];
  for (const placement of invalid) {
    expect(
      request({ tracks: [graphics, { ...track, placements: [opening, placement] }] }),
    ).toBeNull();
  }
  expect(
    request({ tracks: [graphics, { ...graphics, id: "other", placements: [] }, track] }),
  ).toBeNull();
  expect(request({ ...current, outputAudioChannels: 0 })).toBeNull();
});

test("a lock protects placements and their role even when the edit also unlocks the track", () => {
  const locked = { ...track, locked: true };
  const before = { tracks: [locked] };
  const renamed = { tracks: [graphics, { ...locked, label: "Renamed" }] };
  expect(request(renamed, before)).toStrictEqual(renamed);
  expect(
    request({ tracks: [graphics, { ...track, placements: [opening, closing] }] }, before),
  ).toBeNull();
  expect(request({ tracks: [{ ...locked, kind: "overlay" }] }, before)).toBeNull();
  expect(
    request({ tracks: [{ ...locked, placements: [{ ...opening, transitionIn: fade }] }] }, before),
  ).toBeNull();
  expect(
    request(
      { tracks: [graphics, locked] },
      { tracks: [{ ...graphics, locked: true, placements: [] }, locked] },
    ),
  ).toBeNull();
});

test("checks new and resized transitions against the full proposal, preserving moves", () => {
  const withFade = { ...closing, transitionIn: fade };
  const withReveal = { ...opening, transitionOut: { ...fade, id: "exit" } };
  const edit = (...placements: ClipPlacement[]) => ({ tracks: [{ ...track, placements }] });
  const valid = edit(opening, withFade);
  expect(request(valid)).toStrictEqual(valid);
  expect(request(edit(withReveal, withFade))).toBeNull();
  for (const durationFrames of [0, 1.5, 61]) {
    expect(
      request(edit(opening, { ...closing, transitionIn: { ...fade, durationFrames } }), valid),
    ).toBeNull();
  }
  const before = edit(withReveal, { ...withFade, sequenceStartFrame: 90 });
  const moved = edit(withReveal, withFade);
  expect(request(moved, before)).toStrictEqual(moved);
});

test("carries existing transitions onto the overlay but cannot author or resize one there", () => {
  const withFade = { ...opening, transitionIn: fade };
  const overlay = { ...graphics, placements: [withFade] };
  const video = { tracks: [{ ...track, placements: [withFade] }] };
  const moved = { tracks: [overlay] };
  expect(request(moved, video)).toStrictEqual(moved);
  expect(request(moved)).toBeNull();
  const resized = { ...opening, transitionIn: { ...fade, durationFrames: 500 } };
  expect(request({ tracks: [{ ...overlay, placements: [resized] }] }, moved)).toBeNull();
});
