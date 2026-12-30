import type { Meta, StoryObj } from "@storybook/react-vite";
import { useMemo, useState } from "react";
import { expect, fireEvent, fn, waitFor, within } from "storybook/test";
import harbor from "@/fixtures/overlay-harbor.svg?no-inline";
import title from "@/fixtures/overlay-title.svg?no-inline";
import watermark from "@/fixtures/overlay-watermark.svg?no-inline";
import { sampleFrameRate, withSampleProject } from "@/fixtures/video";
import type { Sequence, SequenceSource, SourcesById, VideoClip } from "@/types";
import compileCutList from "@/utils/compileCutList";
import SequenceEditorPage, { type SequenceEditorPageProps } from "./SequenceEditorPage";

// The host supplies a timed render source for each still. Its source range
// also determines how many frames Preview will hold the image.
const titles = {
  harbor: "Harbor",
  studio: "Studio feed",
  title: "Opening title",
  iris: "Iris reveal",
  watermark: "Channel watermark",
};
function clip(id: keyof typeof titles, frames: number): VideoClip {
  return {
    id,
    sourceId: id,
    sourceInFrame: 0,
    sourceOutFrame: frames,
    sourceDurationFrames: frames,
    sourceFrameRate: sampleFrameRate,
  };
}
const clips = [
  clip("harbor", 240),
  clip("studio", 300),
  clip("title", 180),
  clip("iris", 30),
  clip("watermark", 180),
];

type Opening = "title" | "watermark" | "iris";

function edit(first: Opening): Sequence {
  return {
    tracks: [
      {
        id: "overlay",
        kind: "overlay",
        label: "Overlay",
        placements: [
          { id: "opening", clipId: first, sequenceStartFrame: 0 },
          {
            id: "closing",
            clipId: first === "watermark" ? "title" : "watermark",
            sequenceStartFrame: 300,
          },
        ],
      },
      {
        id: "program",
        label: "Program",
        placements: [
          { id: "postcard", clipId: "harbor", sequenceStartFrame: 0 },
          { id: "feed", clipId: "studio", sequenceStartFrame: 240 },
        ],
      },
    ],
  };
}

type OverlayExampleProps = Pick<SequenceEditorPageProps, "onCutListResult" | "onSequenceChange"> & {
  first: Opening;
};

function OverlayExample({ first, onSequenceChange, onCutListResult }: OverlayExampleProps) {
  const [sequence, setSequence] = useState(() => edit(first));
  const [keyBlack, setKeyBlack] = useState(true);
  const sources = useMemo<SourcesById<SequenceSource>>(
    () => ({
      harbor: { s3Location: "harbor.mp4", mediaKind: "video-only", previewImageUrl: harbor },
      studio: {
        s3Location: "studio.mp4",
        mediaKind: "audio-video",
        previewHlsUrl: "./preview-fixtures/composition.m3u8",
      },
      title: { s3Location: "title.mov", mediaKind: "video-only", previewImageUrl: title },
      iris: {
        s3Location: "iris.webm",
        mediaKind: "video-only",
        previewVideoUrl: "./preview-fixtures/iris.webm",
      },
      watermark: {
        s3Location: "watermark.mov",
        mediaKind: "video-only",
        previewImageUrl: watermark,
        ...(keyBlack && { background: "colorkey" }),
      },
    }),
    [keyBlack],
  );
  const result = compileCutList(sequence, clips, sources, sampleFrameRate);

  return (
    <div className="bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-300 px-4 py-3 text-sm dark:border-slate-700">
        <h2 className="font-semibold">{titles[first]}</h2>
        {first === "iris" ? (
          <p>
            Play the half-second reveal or step through the first 30 frames with the arrow keys.
          </p>
        ) : first === "title" ? (
          <p>
            Play from the start. The title clears at 3s and a watermark appears over the video at
            5s.
          </p>
        ) : (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={keyBlack}
              onChange={(event) => setKeyBlack(event.target.checked)}
            />
            Remove the watermark’s black background
          </label>
        )}
      </div>
      <SequenceEditorPage
        initialSequence={sequence}
        clips={clips}
        titles={titles}
        sources={sources}
        slots={{ clipPool: null }}
        onSequenceChange={(next) => {
          setSequence(next);
          onSequenceChange?.(next);
        }}
        onCutListResult={onCutListResult}
      />
      <details className="px-4 pb-4 text-sm">
        <summary className="cursor-pointer font-medium">Inspect compiled CutList</summary>
        <pre className="mt-2 overflow-auto rounded-md bg-slate-900 p-4 text-xs text-slate-100">
          {JSON.stringify(result.ok ? result.cutList : result.issues, null, 2)}
        </pre>
      </details>
    </div>
  );
}

const meta = {
  title: "Examples/Overlay track",
  component: OverlayExample,
  decorators: [withSampleProject],
  parameters: {
    layout: "fullscreen",
    docs: {
      story: { autoplay: true },
      description: {
        component:
          "One overlay track holds two independent graphics. Drag either graphic, then expand Inspect compiled CutList to see the updated overlayTracks and unchanged program cuts. The title and watermark use still previews. The animated iris uses a transparent WebM clip.",
      },
    },
  },
  argTypes: { first: { control: false } },
  args: { first: "title", onSequenceChange: fn(), onCutListResult: fn() },
} satisfies Meta<typeof OverlayExample>;
export default meta;
type Story = StoryObj<typeof meta>;

// Wait for the composed canvas before Chromatic takes the snapshot.
function pixel(picture: HTMLElement, x: number, y: number) {
  const context = (picture as HTMLCanvasElement).getContext("2d")!;
  return context.getImageData(x, y, 1, 1).data;
}

export const AlphaTitle: Story = {
  name: "Alpha title",
  play: async ({ canvas }) => {
    const timeline = within(canvas.getByRole("region", { name: "Sequence timeline" }));
    await fireEvent.click(
      await timeline.findByRole("button", { name: "Opening title Video only" }),
    );
    const picture = canvas.getByRole("img", { name: "Sequence picture" });
    // The bright accent, translucent panel and uncovered sun must all be present.
    await waitFor(() => expect(pixel(picture, 25, 192)[1]).toBeGreaterThan(215), {
      timeout: 5_000,
    });
    const panelRed = pixel(picture, 34, 175)[0];
    await expect(panelRed).toBeGreaterThan(25);
    await expect(panelRed).toBeLessThan(65);
    await expect(pixel(picture, 348, 90)[0]).toBeGreaterThan(245);
  },
};

export const BlackColorKey: Story = {
  name: "Black color key",
  args: { first: "watermark" },
  play: async ({ canvas, userEvent }) => {
    const timeline = within(canvas.getByRole("region", { name: "Sequence timeline" }));
    await fireEvent.click(
      await timeline.findByRole("button", { name: "Channel watermark Video only" }),
    );
    const picture = canvas.getByRole("img", { name: "Sequence picture" });
    const toggle = canvas.getByRole("checkbox", { name: /Remove the watermark/ });
    // Wait until the harbor is visible before checking the black background.
    await waitFor(() => expect(pixel(picture, 348, 90)[0]).toBeGreaterThan(245), {
      timeout: 5_000,
    });
    await userEvent.click(toggle);
    await waitFor(() => expect(pixel(picture, 348, 90)[0]).toBe(0), { timeout: 5_000 });
    await userEvent.click(toggle);
    await waitFor(() => expect(pixel(picture, 348, 90)[0]).toBeGreaterThan(245), {
      timeout: 5_000,
    });
    await expect(pixel(picture, 322, 38)[0]).toBeLessThan(65);
  },
};

export const AnimatedIris: Story = {
  name: "Animated iris",
  args: { first: "iris" },
  play: async ({ canvas }) => {
    const timeline = within(canvas.getByRole("region", { name: "Sequence timeline" }));
    await fireEvent.click(await timeline.findByRole("button", { name: "Iris reveal Video only" }));
    const picture = canvas.getByRole("img", { name: "Sequence picture" });
    await waitFor(() => expect(pixel(picture, 284, 100)[0]).toBeGreaterThan(180), {
      timeout: 5_000,
    });
    await expect(pixel(picture, 10, 10)[0]).toBeLessThan(50);
  },
};
