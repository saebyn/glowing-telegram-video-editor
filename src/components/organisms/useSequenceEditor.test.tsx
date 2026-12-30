import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectProvider } from "@/context/ProjectContext";
import type { CutListResult, Sequence, SequenceTrack } from "@/types";
import { useSequenceEditor } from "./useSequenceEditor";

afterEach(cleanup);

const frameRate = { numerator: 60, denominator: 1 };
const clip = {
  id: "clip",
  sourceId: "recording",
  sourceInFrame: 0,
  sourceOutFrame: 60,
  sourceFrameRate: frameRate,
};
const opening = { id: "opening", clipId: clip.id, sequenceStartFrame: 0 };
const main = { id: "main", label: "Main", placements: [opening] };
const overlay: SequenceTrack = {
  id: "graphics",
  label: "Graphics",
  kind: "overlay",
  placements: [{ ...opening, id: "title" }],
};
const original: Sequence = { tracks: [main] };

function openEditor() {
  const onSequenceChange = vi.fn<(sequence: Sequence) => void>();
  const onCutListResult = vi.fn<(result: CutListResult) => void>();
  const options = {
    initialSequence: original,
    clips: [clip],
    sources: { recording: { s3Location: "recording.mp4", previewHlsUrl: "preview.m3u8" } },
    onSequenceChange,
    onCutListResult,
  };
  const hook = renderHook(useSequenceEditor, {
    initialProps: options,
    wrapper: ({ children }) => <ProjectProvider frameRate={frameRate}>{children}</ProjectProvider>,
  });
  return { ...hook, options, onSequenceChange, onCutListResult };
}

it("commits a toolbar edit across tracks once and restores the entire edit on Undo and Redo", () => {
  const { result, onSequenceChange, onCutListResult } = openEditor();
  const closing = { ...opening, id: "closing", sequenceStartFrame: 60 };
  const next = { tracks: [overlay, { ...main, placements: [opening, closing] }] };
  const edit = vi.fn(() => next);
  act(() => {
    expect(result.current.toolbarProps.applySequenceEdit?.(edit)).toBe(true);
  });
  expect(edit).toHaveBeenCalledExactlyOnceWith(original);
  expect(onSequenceChange).toHaveBeenCalledBefore(onCutListResult);
  expect(onSequenceChange).toHaveBeenCalledExactlyOnceWith(next);
  expect(onCutListResult).toHaveBeenCalledExactlyOnceWith({
    ok: true,
    issues: [],
    cutList: {
      version: "1.0.0",
      inputMedia: [
        {
          s3Location: "recording.mp4",
          sections: Array(3).fill({ startFrame: 0, endFrame: 60 }),
        },
      ],
      outputTrack: [
        { mediaIndex: 0, sectionIndex: 0 },
        { mediaIndex: 0, sectionIndex: 1 },
      ],
      overlayTracks: [{ mediaIndex: 0, sectionIndex: 2, startFrame: 0, type: "alpha" }],
    },
  });
  expect(result.current.timelineProps.durationFrames).toBe(120);

  act(() => result.current.toolbarProps.undo?.());
  expect(result.current.timelineProps.tracks).toEqual(original.tracks);
  expect(result.current.toolbarProps.undo).toBeUndefined();
  act(() => result.current.toolbarProps.redo?.());
  expect(result.current.timelineProps.tracks).toEqual(next.tracks);
  expect(onSequenceChange.mock.calls).toEqual([[next], [original], [next]]);
  expect(onCutListResult).toHaveBeenCalledTimes(3);
  expect(edit).toHaveBeenCalledTimes(1);
});

it("keeps Redo and emits nothing when a compound edit fails or declines to change the sequence", () => {
  const { result, onSequenceChange, onCutListResult } = openEditor();
  act(() => result.current.toolbarProps.addTrack?.());
  const saved = result.current.timelineProps.tracks;
  act(() => result.current.toolbarProps.undo?.());

  const { applySequenceEdit } = result.current;
  const collision = { ...main, placements: [opening, { ...opening, id: "overlap" }] };
  act(() => {
    expect(applySequenceEdit(() => null)).toBe(false);
    expect(applySequenceEdit((current) => current)).toBe(false);
    expect(applySequenceEdit(() => ({ tracks: [overlay, collision] }))).toBe(false);
  });
  expect(result.current.timelineProps.tracks).toEqual(original.tracks);
  expect(result.current.toolbarProps.undo).toBeUndefined();
  expect(onSequenceChange).toHaveBeenCalledTimes(2);
  expect(onCutListResult).toHaveBeenCalledTimes(2);
  act(() => result.current.toolbarProps.redo?.());
  expect(result.current.timelineProps.tracks).toEqual(saved);
});

it("reads the latest working sequence and respects a lock set before React rerenders", () => {
  const { result, onSequenceChange } = openEditor();
  const { applySequenceEdit, timelineProps } = result.current;
  act(() => {
    timelineProps.setTrackLocked?.(main.id, true);
    expect(applySequenceEdit(() => ({ tracks: [overlay] }))).toBe(false);
    expect(applySequenceEdit((current) => ({ tracks: [overlay, ...current.tracks] }))).toBe(true);
  });
  expect(onSequenceChange).toHaveBeenCalledTimes(2);
  expect(result.current.timelineProps.tracks).toEqual([overlay, { ...main, locked: true }]);
});

it("does not overwrite an intervening edit made during the transform", () => {
  const { result, onSequenceChange, onCutListResult } = openEditor();
  const { applySequenceEdit, timelineProps } = result.current;
  act(() => {
    const accepted = applySequenceEdit((current) => {
      timelineProps.setTrackLocked?.(main.id, true);
      return { tracks: [overlay, ...current.tracks] };
    });
    expect(accepted).toBe(false);
  });
  expect(onSequenceChange).toHaveBeenCalledExactlyOnceWith({ tracks: [{ ...main, locked: true }] });
  expect(onCutListResult).toHaveBeenCalledTimes(1);
  act(() => result.current.toolbarProps.undo?.());
  expect(result.current.timelineProps.tracks).toEqual(original.tracks);
});

it("checks retained actions against current inputs, invalid sessions and unmount", () => {
  const { result, options, rerender, unmount, onSequenceChange } = openEditor();
  const { applySequenceEdit } = result.current;
  const title = { ...clip, id: "title" };
  rerender({ ...options, clips: [clip, title] });
  const placement = { ...opening, clipId: title.id };
  act(() => {
    expect(applySequenceEdit(() => ({ tracks: [{ ...main, placements: [placement] }] }))).toBe(
      true,
    );
  });
  // The original pool no longer contains the placed title.
  rerender(options);
  const edit = vi.fn(() => original);
  expect(result.current.toolbarProps.applySequenceEdit).toBeUndefined();
  expect(applySequenceEdit(edit)).toBe(false);
  rerender({ ...options, clips: [clip, title] });
  expect(result.current.toolbarProps.applySequenceEdit).toBeDefined();
  unmount();
  expect(applySequenceEdit(edit)).toBe(false);
  expect(edit).not.toHaveBeenCalled();
  expect(onSequenceChange).toHaveBeenCalledTimes(1);
});

it("commits a valid edit with a gap and reports the export issue separately", () => {
  const { result, onSequenceChange, onCutListResult } = openEditor();
  const later = { ...opening, sequenceStartFrame: 30 };
  const next = { tracks: [overlay, { ...main, placements: [later] }] };
  act(() => {
    expect(result.current.applySequenceEdit(() => next)).toBe(true);
  });
  expect(onSequenceChange).toHaveBeenCalledExactlyOnceWith(next);
  expect(onCutListResult).toHaveBeenCalledExactlyOnceWith({
    ok: false,
    issues: [{ code: "sequence-gap", startFrame: 0, endFrame: 30 }],
  });
});
