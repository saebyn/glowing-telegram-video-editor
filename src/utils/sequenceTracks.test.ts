import { expect, test } from "vitest";
import type { Sequence, SequenceTrack } from "@/types";
import {
  addSequenceTrack,
  overlayFirst,
  removeSequenceTrack,
  reorderSequenceTrack,
} from "./sequenceTracks";

const opening: SequenceTrack = {
  id: "opening",
  label: "Track 1",
  placements: [{ id: "first-placement", clipId: "harbor", sequenceStartFrame: 12 }],
};
const empty: SequenceTrack = { id: "empty", label: "Cutaways", placements: [] };
const closing: SequenceTrack = {
  id: "closing",
  label: "Cutaways",
  placements: [{ id: "final-placement", clipId: "lighthouse", sequenceStartFrame: 240 }],
};
const sequence: Sequence = { tracks: [opening, empty, closing] };

test("add uses an unused default name and preserves placement positions and track order", () => {
  expect(addSequenceTrack(sequence, "new-track")).toStrictEqual({
    tracks: [{ id: "new-track", label: "Track 2", placements: [] }, opening, empty, closing],
  });
});

test("remove targets the empty track by identity and preserves the ordered survivors", () => {
  expect(removeSequenceTrack(sequence, "empty")).toStrictEqual({
    tracks: [opening, closing],
  });
});

test("remove rejects occupied, missing, and last remaining tracks", () => {
  expect(removeSequenceTrack(sequence, "opening")).toBeNull();
  expect(removeSequenceTrack(sequence, "missing")).toBeNull();
  expect(removeSequenceTrack({ tracks: [empty] }, "empty")).toBeNull();
});

test("the single overlay stays above new and reordered video tracks", () => {
  const next = addSequenceTrack(sequence, "graphics", "overlay");
  const overlay = { id: "graphics", label: "Overlay", kind: "overlay", placements: [] } as const;
  expect(next.tracks).toStrictEqual([overlay, ...sequence.tracks]);
  expect(addSequenceTrack(next, "duplicate", "overlay")).toBe(next);
  expect(addSequenceTrack(next, "video").tracks).toStrictEqual([
    overlay,
    { id: "video", label: "Track 2", placements: [] },
    ...sequence.tracks,
  ]);
  expect(reorderSequenceTrack(next, "graphics", 1)).toBeNull();
  expect(reorderSequenceTrack(next, "opening", 0)).toBeNull();
  expect(reorderSequenceTrack(next, "closing", 1)?.tracks).toStrictEqual([
    overlay,
    closing,
    opening,
    empty,
  ]);
  expect(removeSequenceTrack(next, "graphics")).toStrictEqual(sequence);
  expect(overlayFirst({ tracks: [opening, overlay, empty, closing] })).toStrictEqual(next);
});
