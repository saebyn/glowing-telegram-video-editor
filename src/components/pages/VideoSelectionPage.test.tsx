import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { TimelineEditor, TimelineState } from "@keplar-404/react-timeline-editor";
import type { Ref } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectProvider } from "@/context/ProjectContext";
import type { RawVideoMetadata, VideoClip } from "@/types";
import parseContent from "@/utils/parseData";
import VideoSelectionPage from "./VideoSelectionPage";

afterEach(cleanup);

// Happy DOM has no layout. Exercise the widget's public callbacks without faking its geometry.
vi.mock("@keplar-404/react-timeline-editor", async () => {
  const { useImperativeHandle, useState } = await import("react");
  return {
    Timeline: ({
      ref: widgetRef,
      onClickTimeArea,
      onClickRow,
      editorData,
      getActionRender,
    }: TimelineEditor & { ref?: Ref<Pick<TimelineState, "setTime">> }) => {
      const [time, setTime] = useState(0);
      useImperativeHandle(widgetRef, () => ({ setTime }));
      return (
        <>
          {[0.078, 9.75].map((seconds) => (
            <div
              key={seconds}
              role="presentation"
              onClick={(event) => {
                if (onClickTimeArea?.(seconds, event) !== false) setTime(seconds);
              }}
            >
              <button type="button">Seek at {seconds} seconds</button>
            </div>
          ))}
          {editorData.map((row) => (
            <div
              key={row.id}
              role="presentation"
              onClick={(event) => onClickRow?.(event, { row, time: 0.078 })}
            >
              {row.actions.map((action) => (
                <div key={action.id}>{getActionRender?.(action, row)}</div>
              ))}
            </div>
          ))}
          <output aria-label="Widget cursor time">{time}</output>
        </>
      );
    },
  };
});

// Simulate only the HLS transport. Observe seeks on the actual media element.
vi.mock("hls.js", () => ({
  default: class {
    static Events = { ERROR: "error" };
    static isSupported = () => true;
    on() {}
    loadSource() {}
    attachMedia() {}
    detachMedia() {}
    destroy() {}
  },
}));

const rawSource: RawVideoMetadata = {
  sourceId: "source-a",
  frameRate: { numerator: 60, denominator: 1 },
  title: "Source A",
  video_url: "/source.m3u8",
  length: "PT10S",
  highlights: [],
  attentions: [],
  transcription_errors: [],
  silences: [],
  chat_history: [],
  transcript: [],
};

const nearbyHighlights = [
  { description: "First highlight", timestamp_start: "PT0.100S", timestamp_end: "PT1S" },
  { description: "Second highlight", timestamp_start: "PT0.106S", timestamp_end: "PT2S" },
  { description: "Other highlight", timestamp_start: "PT4S", timestamp_end: "PT5S" },
];

it("seeks from the source timeline on the native grid and mirrors playback without seeking back", () => {
  const { container } = render(
    <ProjectProvider frameRate={{ numerator: 30, denominator: 1 }}>
      <VideoSelectionPage content={parseContent(rawSource)} />
    </ProjectProvider>,
  );
  const video = container.querySelector("video")!;
  const timeline = within(screen.getByRole("region", { name: "Source timeline" }));

  const ruler = timeline.getByRole("button", { name: "Seek at 0.078 seconds" });
  fireEvent.click(ruler, { shiftKey: true, detail: 1 });
  expect(video.currentTime).toBe(0);
  expect(timeline.getByLabelText("Widget cursor time")).toHaveTextContent(/^0$/);
  fireEvent.click(ruler, { detail: 1 });
  expect(video.currentTime).toBeCloseTo(5 / 60, 10);

  video.currentTime = 0.121;
  fireEvent.timeUpdate(video);
  expect(Number(timeline.getByLabelText("Widget cursor time").textContent)).toBeCloseTo(7 / 60, 10);
  expect(video.currentTime).toBe(0.121);
});

it("adds the original source range on Shift-click without moving playback or toggling it off", () => {
  const frameRate = { numerator: 60, denominator: 1 };
  const content = parseContent({ ...rawSource, highlights: nearbyHighlights });
  const onExport = vi.fn();
  const { container } = render(
    <ProjectProvider frameRate={{ numerator: 30, denominator: 1 }}>
      <VideoSelectionPage content={content} onExport={onExport} />
    </ProjectProvider>,
  );
  const video = container.querySelector("video")!;
  video.currentTime = 2;
  fireEvent.timeUpdate(video);

  const timeline = within(screen.getByRole("region", { name: "Source timeline" }));
  const range = timeline.getByRole("button", { name: "Second highlight" });
  fireEvent.click(range, { shiftKey: true, detail: 1 });
  fireEvent.click(range, { shiftKey: true, detail: 1 });
  expect(video.currentTime).toBe(2);
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Export" }));
  expect(onExport).toHaveBeenCalledWith([
    expect.objectContaining({
      sourceId: "source-a",
      sourceFrameRate: frameRate,
      sourceInFrame: 6,
      sourceOutFrame: 120,
    }),
  ]);
});

it("seeks without adding a clip on a plain range click and adds on keyboard activation", () => {
  const { container } = render(
    <VideoSelectionPage content={parseContent({ ...rawSource, highlights: nearbyHighlights })} />,
  );
  const video = container.querySelector("video")!;
  const timeline = within(screen.getByRole("region", { name: "Source timeline" }));
  const range = timeline.getByRole("button", { name: "Other highlight" });

  fireEvent.click(range, { detail: 1 });
  expect(video.currentTime).toBeCloseTo(5 / 60, 10);
  expect(screen.queryByRole("heading", { name: "Selected Clips" })).not.toBeInTheDocument();

  video.currentTime = 2;
  fireEvent.timeUpdate(video);
  fireEvent.click(range, { detail: 0 }); // Native click dispatched by keyboard activation.
  expect(video.currentTime).toBe(2);
  expect(screen.getByRole("heading", { name: "Selected Clips" })).toBeVisible();
});

it("seeks, copies the playhead and exports cuts on the native source grid", () => {
  const frameRate = { numerator: 60, denominator: 1 };
  const content = parseContent({
    sourceId: "source-a",
    frameRate,
    title: "Source A",
    video_url: "/source.m3u8",
    length: "PT2.25S",
    highlights: [{ description: "Moment", timestamp_start: "PT0.05S", timestamp_end: "PT0.3S" }],
    attentions: [],
    transcription_errors: [],
    silences: [],
    chat_history: [],
    transcript: [],
  });
  const onExport = vi.fn();
  const { container } = render(
    <ProjectProvider frameRate={{ numerator: 30, denominator: 1 }}>
      <VideoSelectionPage content={content} onExport={onExport} />
    </ProjectProvider>,
  );
  const video = container.querySelector("video")!;
  const row = within(screen.getByRole("row", { name: /Moment/ }));
  fireEvent.click(row.getByRole("link", { name: "00:00.05" }));
  expect(video.currentTime).toBeCloseTo(0.05, 10);
  fireEvent.click(row.getByRole("button", { name: "Clip" }));

  fireEvent.keyDown(document, { key: "ArrowRight" });
  fireEvent.keyDown(document, { key: "ArrowRight" });
  expect(video.currentTime).toBeCloseTo(5 / 60, 10);

  video.currentTime = 0.12;
  fireEvent.timeUpdate(video);
  fireEvent.click(screen.getByTitle("Copy in point from playhead"));
  fireEvent.click(screen.getByTitle("Copy out point from playhead")); // would make the range empty
  fireEvent.click(screen.getAllByRole("button", { name: /Export/ })[0]);

  expect(onExport).toHaveBeenCalledWith([
    expect.objectContaining({
      sourceId: "source-a",
      sourceFrameRate: frameRate,
      sourceDurationFrames: 135,
      sourceInFrame: 7,
      sourceOutFrame: 18,
    }),
  ]);

  video.currentTime = 0.25;
  fireEvent.timeUpdate(video);
  fireEvent.click(screen.getByTitle("Copy out point from playhead"));
  fireEvent.click(screen.getAllByRole("button", { name: /Export/ })[0]);
  expect(onExport).toHaveBeenLastCalledWith([
    expect.objectContaining({ sourceInFrame: 7, sourceOutFrame: 15 }),
  ]);
});

it("exports distinct source ranges that start on the same snapped frame", () => {
  const content = parseContent({ ...rawSource, highlights: nearbyHighlights });
  const onExport = vi.fn();
  render(<VideoSelectionPage content={content} onExport={onExport} />);

  for (const name of [/First highlight/, /Second highlight/]) {
    const row = within(screen.getByRole("row", { name }));
    fireEvent.click(row.getByRole("button", { name: "Clip" }));
  }
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Export" }));

  expect(onExport).toHaveBeenCalledWith([
    expect.objectContaining({ sourceInFrame: 6, sourceOutFrame: 60 }),
    expect.objectContaining({ sourceInFrame: 6, sourceOutFrame: 120 }),
  ]);
});

it("selects all valid highlight ranges once on the native source grid", () => {
  const content = parseContent({ ...rawSource, highlights: nearbyHighlights });
  content.highlights.push(
    content.highlights[0],
    { sourceFrame: 540, sourceOutFrame: 720, description: "Clamped highlight" },
    { sourceFrame: 600, sourceOutFrame: 660, description: "Beyond the source" },
  );
  const onExport = vi.fn();
  render(
    <ProjectProvider frameRate={{ numerator: 30, denominator: 1 }}>
      <VideoSelectionPage content={content} onExport={onExport} />
    </ProjectProvider>,
  );

  const selectAll = screen.getByRole("button", { name: "Select all highlights" });
  fireEvent.click(selectAll);
  expect(selectAll).toBeDisabled();
  fireEvent.click(selectAll);
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Export" }));

  expect(onExport).toHaveBeenCalledWith([
    expect.objectContaining({ sourceInFrame: 6, sourceOutFrame: 60 }),
    expect.objectContaining({ sourceInFrame: 6, sourceOutFrame: 120 }),
    expect.objectContaining({ sourceInFrame: 240, sourceOutFrame: 300 }),
    expect.objectContaining({ sourceInFrame: 540, sourceOutFrame: 600 }),
  ]);
  for (const clip of onExport.mock.calls[0][0]) {
    expect(clip.sourceFrameRate).toEqual(rawSource.frameRate);
  }
});

it("bulk selection preserves manual selections, edited bounds, and the existing order", () => {
  const content = parseContent({ ...rawSource, highlights: nearbyHighlights });
  content.attentions = [{ sourceFrame: 300, sourceOutFrame: 390, description: "Manual section" }];
  const onExport = vi.fn();
  const { container } = render(<VideoSelectionPage content={content} onExport={onExport} />);
  const timeline = within(screen.getByRole("region", { name: "Source timeline" }));
  fireEvent.click(timeline.getByRole("button", { name: "Manual section" }), {
    shiftKey: true,
    detail: 1,
  });
  fireEvent.click(
    within(screen.getByRole("row", { name: /First highlight/ })).getByRole("button", {
      name: "Clip",
    }),
  );

  const video = container.querySelector("video")!;
  video.currentTime = 0.5;
  fireEvent.timeUpdate(video);
  const selected = within(screen.getByRole("complementary", { name: "Selected Clips" }));
  fireEvent.click(selected.getAllByTitle("Copy in point from playhead")[1]);
  fireEvent.click(selected.getAllByTitle("Move up")[1]);
  fireEvent.click(screen.getByRole("button", { name: "Select all highlights" }));
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Export" }));

  expect(onExport).toHaveBeenLastCalledWith([
    expect.objectContaining({ sourceInFrame: 30, sourceOutFrame: 60 }),
    expect.objectContaining({ sourceInFrame: 300, sourceOutFrame: 390 }),
    expect.objectContaining({ sourceInFrame: 6, sourceOutFrame: 120 }),
    expect.objectContaining({ sourceInFrame: 240, sourceOutFrame: 300 }),
  ]);

  fireEvent.click(selected.getAllByTitle("Remove")[3]);
  expect(screen.getByRole("button", { name: "Select all highlights" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Select all highlights" }));
  expect(selected.getAllByRole("listitem")).toHaveLength(4);
});

it("disables bulk selection when there are no highlights", () => {
  render(<VideoSelectionPage content={parseContent(rawSource)} />);
  expect(screen.getByRole("button", { name: "Select all highlights" })).toBeDisabled();
});

it("filters every sidebar annotation on a shared frame independently", () => {
  const content = parseContent({ ...rawSource, highlights: nearbyHighlights });
  render(<VideoSelectionPage content={content} />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle navigation menu" }));
  const nav = within(screen.getByRole("navigation"));
  expect(nav.getByRole("link", { name: /First highlight/ })).toBeVisible();
  expect(nav.getByRole("link", { name: /Second highlight/ })).toBeVisible();

  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Other highlight" } });

  expect(nav.queryAllByRole("link", { name: /(?:First|Second) highlight/ })).toHaveLength(0);
  expect(nav.getByRole("link", { name: /Other highlight/ })).toBeVisible();
});

it("removes every table row for annotations removed from a shared frame", () => {
  const content = parseContent({ ...rawSource, highlights: nearbyHighlights });
  const { rerender } = render(<VideoSelectionPage content={content} />);

  rerender(
    <VideoSelectionPage content={{ ...content, highlights: content.highlights.slice(2) }} />,
  );

  expect(screen.queryAllByRole("row", { name: /(?:First|Second) highlight/ })).toHaveLength(0);
  expect(screen.getByRole("row", { name: /Other highlight/ })).toBeVisible();
});

it("keeps playback in place and uses the corrected source duration for timeline seeks", () => {
  const content = parseContent(rawSource);
  const { container, rerender } = render(<VideoSelectionPage content={content} />);
  const seekNearEnd = () => {
    const timeline = within(screen.getByRole("region", { name: "Source timeline" }));
    fireEvent.click(timeline.getByRole("button", { name: "Seek at 9.75 seconds" }));
  };
  seekNearEnd();
  expect(container.querySelector("video")!.currentTime).toBe(9.75);

  rerender(<VideoSelectionPage content={{ ...content, durationFrames: 540 }} />);

  expect(container.querySelector("video")!.currentTime).toBe(9.75);
  seekNearEnd();
  expect(container.querySelector("video")!.currentTime).toBe(9);
});

it("notifies every selection edit and restores the ordered trimmed draft without emitting on mount", () => {
  const content = parseContent({ ...rawSource, highlights: nearbyHighlights });
  const onSelectedClipsChange = vi.fn<(clips: VideoClip[]) => void>();
  const onExport = vi.fn();
  const { container, rerender, unmount } = render(
    <VideoSelectionPage
      content={content}
      onSelectedClipsChange={onSelectedClipsChange}
      onExport={onExport}
    />,
  );
  const main = within(screen.getByRole("main"));
  const first = within(screen.getByRole("row", { name: /First highlight/ }));
  fireEvent.click(first.getByRole("button", { name: "Clip" }));
  fireEvent.click(first.getByRole("button", { name: "Clip" }));
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(1);

  const timeline = within(screen.getByRole("region", { name: "Source timeline" }));
  fireEvent.click(timeline.getByRole("button", { name: "Other highlight" }), {
    shiftKey: true,
    detail: 1,
  });
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(2);

  const video = container.querySelector("video")!;
  const selection = within(screen.getByRole("complementary", { name: "Selected Clips" }));
  video.currentTime = 0.5;
  fireEvent.timeUpdate(video);
  fireEvent.click(selection.getAllByTitle("Copy in point from playhead")[0]);
  fireEvent.click(selection.getAllByTitle("Copy in point from playhead")[0]);
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(3);
  video.currentTime = 0.75;
  fireEvent.timeUpdate(video);
  fireEvent.click(selection.getAllByTitle("Copy out point from playhead")[0]);
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(4);
  fireEvent.click(selection.getAllByTitle("Move up")[1]);
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(5);

  const draft = JSON.parse(
    JSON.stringify(onSelectedClipsChange.mock.lastCall![0]),
  ) as VideoClip[];
  expect(draft).toEqual([
    expect.objectContaining({ id: "source-a:section:240-300", sourceInFrame: 240 }),
    expect.objectContaining({
      id: "source-a:section:6-60",
      sourceInFrame: 30,
      sourceOutFrame: 45,
      sourceId: "source-a",
      sourceFrameRate: rawSource.frameRate,
    }),
  ]);

  // A persistence acknowledgement is not a replacement of the working selection.
  rerender(
    <VideoSelectionPage
      content={content}
      initialSelectedClips={[]}
      onSelectedClipsChange={onSelectedClipsChange}
      onExport={onExport}
    />,
  );
  fireEvent.click(main.getByRole("button", { name: "Export" }));
  expect(onExport).toHaveBeenLastCalledWith(draft);
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(5);
  unmount();

  render(
    <VideoSelectionPage
      content={content}
      initialSelectedClips={draft}
      onSelectedClipsChange={onSelectedClipsChange}
      onExport={onExport}
    />,
  );
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(5);
  fireEvent.click(screen.getByRole("button", { name: "Select all highlights" }));
  const completed = [...draft, expect.objectContaining({ id: "source-a:section:6-120" })];
  expect(onSelectedClipsChange).toHaveBeenLastCalledWith(completed);
  const restored = within(screen.getByRole("complementary", { name: "Selected Clips" }));
  expect(restored.getAllByRole("listitem")).toHaveLength(3);
  fireEvent.click(restored.getByRole("button", { name: /Export/ }));
  fireEvent.click(restored.getByRole("button", { name: /Export/ }));
  expect(onExport).toHaveBeenLastCalledWith(completed);
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(6);
  expect(restored.getAllByRole("listitem")).toHaveLength(3);

  fireEvent.click(restored.getAllByTitle("Remove")[2]);
  expect(onSelectedClipsChange).toHaveBeenLastCalledWith(draft);
  fireEvent.click(restored.getByRole("button", { name: "Clear" }));
  expect(onSelectedClipsChange).toHaveBeenLastCalledWith([]);
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(8);
});

it("reports generated silence clips once and supports edits without a listener", () => {
  const content = parseContent({ ...rawSource, length: "PT300S" });
  content.silences = [{ sourceFrame: 3_600, sourceOutFrame: 7_200 }];
  const onSelectedClipsChange = vi.fn<(clips: VideoClip[]) => void>();
  const { rerender } = render(
    <VideoSelectionPage content={content} onSelectedClipsChange={onSelectedClipsChange} />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Clip Silences" }));
  fireEvent.click(screen.getByRole("button", { name: "Clip Silences" }));
  expect(onSelectedClipsChange).toHaveBeenCalledTimes(1);
  const draft = onSelectedClipsChange.mock.lastCall![0];
  expect(draft).toEqual([
    expect.objectContaining({ sourceInFrame: 0, sourceOutFrame: 3_600 }),
    expect.objectContaining({ sourceInFrame: 7_200, sourceOutFrame: 18_000 }),
  ]);

  const onExport = vi.fn();
  rerender(
    <VideoSelectionPage
      key="reopened"
      content={content}
      initialSelectedClips={draft}
      onExport={onExport}
    />,
  );
  const selection = within(screen.getByRole("complementary", { name: "Selected Clips" }));
  fireEvent.click(selection.getAllByTitle("Move up")[1]);
  fireEvent.click(selection.getByRole("button", { name: /Export/ }));
  expect(onExport).toHaveBeenLastCalledWith([draft[1], draft[0]]);
  rerender(<VideoSelectionPage key="discarded" content={content} />);
  expect(screen.queryByRole("heading", { name: "Selected Clips" })).not.toBeInTheDocument();
});

it("rejects wrong-source, duplicate, out-of-bounds and incompatible frame-grid entries", () => {
  const content = parseContent(rawSource);
  const valid: VideoClip = {
    id: "valid",
    sourceId: content.sourceId,
    sourceFrameRate: { numerator: 120, denominator: 2 },
    sourceInFrame: 10,
    sourceOutFrame: 50,
  };
  const draft = [
    valid,
    { ...valid, sourceId: "source-b", id: "foreign" },
    { ...valid, sourceInFrame: 20 },
    { ...valid, id: "out-of-bounds", sourceOutFrame: 601 },
    { ...valid, id: "wrong-grid", sourceFrameRate: { numerator: 30, denominator: 1 } },
    { ...valid, id: "fractional", sourceInFrame: 10.5 },
  ];
  const onSelectedClipsChange = vi.fn();
  const onExport = vi.fn();
  const { rerender } = render(
    <VideoSelectionPage
      content={content}
      initialSelectedClips={draft}
      onSelectedClipsChange={onSelectedClipsChange}
      onExport={onExport}
    />,
  );
  const main = within(screen.getByRole("main"));
  expect(main.getByRole("alert")).toHaveTextContent("5 saved clip(s)");
  expect(main.getByRole("button", { name: "Export" })).toBeDisabled();
  expect(onSelectedClipsChange).not.toHaveBeenCalled();
  fireEvent.click(main.getByRole("button", { name: "Discard unavailable clips" }));
  expect(onSelectedClipsChange).toHaveBeenCalledOnce();
  expect(onSelectedClipsChange).toHaveBeenLastCalledWith([valid]);
  fireEvent.click(main.getByRole("button", { name: "Export" }));
  expect(onExport).toHaveBeenLastCalledWith([valid]);

  rerender(
    <VideoSelectionPage
      content={{ ...content, sourceId: "source-b" }}
      initialSelectedClips={[valid]}
      onSelectedClipsChange={onSelectedClipsChange}
      onExport={onExport}
    />,
  );
  expect(screen.queryByRole("heading", { name: "Selected Clips" })).not.toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("1 saved clip(s)");
  expect(onSelectedClipsChange).toHaveBeenCalledOnce();
});
