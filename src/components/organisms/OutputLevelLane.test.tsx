import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { OutputLevelControls } from "./outputLevelControls";
import OutputLevelLane from "./OutputLevelLane";

afterEach(cleanup);

const frameRate = { numerator: 60, denominator: 1 };
const layout = {
  spans: ["a", "b"].map((id, i) => ({
    start: 240 * i,
    end: 240 * (i + 1),
    sourceId: id,
    sourceInFrame: i * 240,
    sourceFrameRate: frameRate,
    placementId: id,
    locked: false,
  })),
  points: [
    { frame: 239, placementId: "a", locked: false, volume: 1 },
    { frame: 240, placementId: "b", locked: false, volume: 1 },
  ],
};

function lane(overrides: Partial<OutputLevelControls> = {}, leftFrame = 0) {
  const select = vi.fn(),
    preview = vi.fn(),
    commit = vi.fn(),
    onSeek = vi.fn();
  render(
    <OutputLevelLane
      controls={{
        layout,
        selection: null,
        snap: true,
        bypassed: false,
        select,
        preview,
        commit,
        ...overrides,
      }}
      sources={{
        b: {
          s3Location: "b",
          mediaKind: "audio-only",
          waveformPeaks: [0, 1],
          waveformDurationFrames: 480,
        },
      }}
      frameRate={frameRate}
      durationFrames={480}
      playheadFrame={240}
      leftFrame={leftFrame}
      width={480}
      pixelsPerFrame={1}
      onSeek={onSeek}
    />,
  );
  const plot = screen.getByRole("group", { name: "Output level envelope" });
  plot.setPointerCapture = vi.fn();
  return { plot, select, preview, commit, onSeek };
}
const pointer = { pointerId: 1, isPrimary: true, button: 0 };

it("separates neighboring handles and moves relative to the grab without snapping back to a cut", () => {
  const { plot, preview, commit } = lane();
  const [first, second] = screen.getAllByRole("button");
  expect(first.style.top).not.toBe(second.style.top);
  fireEvent.pointerDown(second, { ...pointer, clientX: 248, clientY: 73 });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 248, clientY: 100 });
  expect(preview).toHaveBeenLastCalledWith({
    kind: "point",
    frame: 240,
    toFrame: 240,
    volume: 10 ** (-6 / 20),
  });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 251, clientY: 73 });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.pointerUp(plot, pointer);
  expect(commit).toHaveBeenCalledExactlyOnceWith({
    kind: "point",
    frame: 240,
    toFrame: 243,
  });
});

it("snaps range boundaries in sequence coordinates and edits the selection in one gesture", () => {
  const { plot, select, commit } = lane({ selection: { start: 179, end: 240 } }, 100);
  fireEvent.pointerDown(plot, { ...pointer, clientX: 79, clientY: 140 });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 145, clientY: 140 });
  fireEvent.pointerUp(plot, pointer);
  expect(select).toHaveBeenCalledWith({ start: 179, end: 240 });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.pointerDown(plot, { ...pointer, clientX: 98, clientY: 41 });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 98, clientY: 161 });
  fireEvent.pointerUp(plot, pointer);
  expect(commit).toHaveBeenCalledExactlyOnceWith({
    kind: "range",
    start: 179,
    end: 240,
    volume: 0.001,
  });
});

it("seeks on click and adds at the clicked frame on double click", () => {
  const { plot, onSeek, commit } = lane({}, 100);
  fireEvent.pointerDown(plot, { ...pointer, clientX: 30, clientY: 100 });
  fireEvent.pointerUp(plot, pointer);
  expect(onSeek).toHaveBeenCalledWith(130);
  fireEvent.doubleClick(plot, { clientX: 80 });
  expect(commit).toHaveBeenCalledExactlyOnceWith({ kind: "add", frame: 180 });
});

it.each(["escape", "cancel", "lost capture"])("discards drafts on %s", (reason) => {
  const { plot, commit, preview } = lane();
  fireEvent.pointerDown(plot, { ...pointer, clientX: 55, clientY: 41 });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 55, clientY: 175 });
  expect(preview).toHaveBeenCalledWith({ kind: "range", start: 0, end: 240, volume: "mute" });
  if (reason === "escape") fireEvent.keyDown(window, { key: "Escape" });
  else if (reason === "cancel") fireEvent.pointerCancel(plot, pointer);
  else fireEvent.lostPointerCapture(plot, pointer);
  expect(preview).toHaveBeenLastCalledWith(null);
  fireEvent.pointerUp(plot, pointer);
  expect(commit).not.toHaveBeenCalled();
});

it("coalesces keyboard repeats until keyup and deletes only the focused point", () => {
  const { preview, commit } = lane();
  const point = screen.getAllByRole("button")[1];
  fireEvent.keyDown(point, { key: "ArrowRight" });
  fireEvent.keyDown(point, { key: "ArrowRight", repeat: true });
  expect(preview).toHaveBeenLastCalledWith({ kind: "point", frame: 240, toFrame: 242 });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.keyUp(point, { key: "ArrowRight" });
  expect(commit).toHaveBeenCalledExactlyOnceWith({ kind: "point", frame: 240, toFrame: 242 });
  fireEvent.keyDown(point, { key: "Delete" });
  expect(commit).toHaveBeenLastCalledWith({ kind: "remove", frame: 240 });
});

it("projects source peaks only onto visible ranges and excludes off-screen handles", () => {
  const { plot } = lane({}, 240);
  expect(screen.getAllByRole("button")).toHaveLength(1);
  const path = plot.querySelector("path");
  expect(path?.getAttribute("d")).toMatch(/^M0 22v152/);
});

it("preserves a muted point's stored gain during a horizontal move", () => {
  const { plot, commit } = lane({
    layout: { ...layout, points: [{ ...layout.points[1], volume: 0, unmutedVolume: 0.25 }] },
  });
  fireEvent.pointerDown(screen.getByRole("button"), { ...pointer, clientX: 240, clientY: 181 });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 231, clientY: 181 });
  fireEvent.pointerUp(plot, pointer);
  expect(commit).toHaveBeenCalledExactlyOnceWith({ kind: "point", frame: 240, toFrame: 231 });
});

it("does not create edits in a locked span or expose derived points as buttons", () => {
  const { plot, commit } = lane({
    layout: {
      points: [
        { ...layout.points[0], derived: true },
        { ...layout.points[1], locked: true },
      ],
      spans: layout.spans.map((span) => ({ ...span, locked: true })),
    },
  });
  expect(screen.getByRole("button")).toBeDisabled();
  fireEvent.doubleClick(plot, { clientX: 70 });
  fireEvent.pointerDown(plot, { ...pointer, clientX: 100, clientY: 41 });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 100, clientY: 140 });
  fireEvent.pointerUp(plot, pointer);
  expect(commit).not.toHaveBeenCalled();
});

it("stops fast moves at the neighboring point without trapping handles on cut markers", () => {
  const { plot, commit } = lane({
    layout: { ...layout, points: [{ ...layout.points[0], frame: 235 }, layout.points[1]] },
  });
  const handle = screen.getAllByRole("button")[1];
  fireEvent.pointerDown(handle, { ...pointer, clientX: 240, clientY: 80 });
  fireEvent.pointerMove(plot, { ...pointer, clientX: 205, clientY: 80 });
  fireEvent.pointerUp(plot, pointer);
  expect(commit).toHaveBeenCalledExactlyOnceWith({ kind: "point", frame: 240, toFrame: 236 });
  fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
  fireEvent.keyUp(handle, { key: "ArrowLeft" });
  expect(commit).toHaveBeenLastCalledWith({ kind: "point", frame: 240, toFrame: 236 });
});
