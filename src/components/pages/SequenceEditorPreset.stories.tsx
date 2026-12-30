import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";
import harbor from "@/fixtures/overlay-harbor.svg?no-inline";
import title from "@/fixtures/overlay-title.svg?no-inline";
import watermark from "@/fixtures/overlay-watermark.svg?no-inline";
import lighthouse from "@/fixtures/sequence-lighthouse.svg?no-inline";
import { sampleFrameRate, withSampleProject } from "@/fixtures/video";
import {
  SequenceEditButton,
  SequenceEditorPage,
  SequenceTransportControls,
  type Sequence,
  type SequenceEditorPageProps,
  type SequenceToolbarProps,
  type VideoClip,
} from "@/index";

const original: Sequence = {
  tracks: [
    {
      id: "program",
      label: "Program",
      placements: [{ id: "opening", clipId: "harbor", sequenceStartFrame: 0 }],
    },
  ],
};

function clip(id: string, frames: number, sourceDurationFrames = frames): VideoClip {
  return {
    id,
    sourceId: id,
    sourceFrameRate: sampleFrameRate,
    sourceInFrame: 0,
    sourceOutFrame: frames,
    sourceDurationFrames,
  };
}

// The harbor source has one extra second beyond the trim for the outro fade.
const clips = [
  clip("harbor", 360, 420),
  clip("title", 180),
  clip("watermark", 120),
  clip("outro", 180),
];
const titles = { harbor: "Harbor", title: "Opening title", watermark: "Watermark", outro: "Outro" };
const sources = {
  harbor: { s3Location: "harbor.mp4", mediaKind: "video-only", previewImageUrl: harbor },
  title: { s3Location: "title.mov", mediaKind: "video-only", previewImageUrl: title },
  watermark: {
    s3Location: "watermark.mov",
    mediaKind: "video-only",
    previewImageUrl: watermark,
    background: "colorkey",
  },
  outro: { s3Location: "lighthouse.mp4", mediaKind: "video-only", previewImageUrl: lighthouse },
} as const;

function withPreset(current: Sequence, outroStart: number): Sequence | null {
  const [program] = current.tracks;
  if (current.tracks.length !== 1 || program.id !== "program" || program.locked) return null;
  return {
    ...current,
    tracks: [
      {
        id: "graphics",
        kind: "overlay",
        label: "Graphics",
        placements: [
          { id: "title", clipId: "title", sequenceStartFrame: 0 },
          { id: "mark", clipId: "watermark", sequenceStartFrame: 240 },
        ],
      },
      {
        ...program,
        placements: [
          ...program.placements,
          {
            id: "closing",
            clipId: "outro",
            sequenceStartFrame: outroStart,
            transitionIn: { id: "fade", kind: "fade", durationFrames: 60 },
          },
        ],
      },
    ],
  };
}

function PresetToolbar({
  applySequenceEdit,
  addOverlayTrack,
  navigation,
  transport,
  undo,
  redo,
}: SequenceToolbarProps) {
  const [blocked, setBlocked] = useState(false);
  return (
    <header className="flex flex-wrap items-center gap-3">
      <SequenceTransportControls {...transport} />
      <button
        type="button"
        className="rounded bg-teal-700 px-3 py-1 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
        disabled={!applySequenceEdit || !addOverlayTrack}
        onClick={() => {
          const applied = applySequenceEdit?.((current) =>
            withPreset(current, transport.durationFrames),
          );
          setBlocked(!applied);
        }}
      >
        Apply preset
      </button>
      <SequenceEditButton onClick={undo}>Undo</SequenceEditButton>
      <SequenceEditButton onClick={redo}>Redo</SequenceEditButton>
      <SequenceEditButton onClick={navigation?.fitToView}>Fit to view</SequenceEditButton>
      {blocked && (
        <output className="w-full text-sm text-amber-800 dark:text-amber-200">
          Preset couldn’t be applied. Check that Program is unlocked and try again.
        </output>
      )}
      <p className="w-full text-sm">
        The Field Notes preset adds an opening title, a watermark at 4s and a fade into the outro.
        One Undo removes all three.
      </p>
    </header>
  );
}

function PresetExample(
  props: Pick<SequenceEditorPageProps, "onSequenceChange" | "onCutListResult">,
) {
  return (
    <SequenceEditorPage
      {...props}
      initialSequence={original}
      clips={clips}
      sources={sources}
      titles={titles}
      slots={{ toolbar: PresetToolbar, clipPool: null }}
    />
  );
}

const meta = {
  title: "Examples/Sequence editor preset",
  component: PresetExample,
  decorators: [withSampleProject],
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "A custom toolbar uses applySequenceEdit to add a graphics track, two overlays and a closing clip with a one-second fade. Each action emits one sequence snapshot and one CutList result. Inspect both in Actions.",
      },
    },
  },
  args: { onSequenceChange: fn(), onCutListResult: fn() },
} satisfies Meta<typeof PresetExample>;
export default meta;
type Story = StoryObj<typeof meta>;

// Wait for the actual composed frame before taking either Storybook snapshot.
function pixel(picture: HTMLElement, x: number, y: number) {
  return (picture as HTMLCanvasElement).getContext("2d")!.getImageData(x, y, 1, 1).data;
}

export const ApplyPreset: Story = {
  name: "Apply preset",
  play: async ({ canvas }) => {
    const picture = canvas.getByRole("img", { name: "Sequence picture" });
    await waitFor(() => expect(pixel(picture, 348, 90)[0]).toBeGreaterThan(245), {
      timeout: 5_000,
    });
  },
};

export const UndoAndRedo: Story = {
  name: "One-step undo and redo",
  play: async ({ canvas, args, userEvent }) => {
    const timeline = within(canvas.getByRole("region", { name: "Sequence timeline" }));
    const apply = canvas.getByRole("button", { name: "Apply preset" });
    await userEvent.click(apply);
    await expect(args.onSequenceChange).toHaveBeenCalledTimes(1);
    await expect(args.onCutListResult).toHaveBeenCalledTimes(1);
    await expect(args.onCutListResult).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        cutList: expect.objectContaining({
          overlayTracks: [
            expect.objectContaining({ startFrame: 0, type: "alpha" }),
            expect.objectContaining({ startFrame: 240, type: "colorkey" }),
          ],
          outputTrack: [
            expect.anything(),
            expect.objectContaining({ transitionIn: { type: "fade", duration: 60 } }),
          ],
        }),
      }),
    );
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(args.onSequenceChange).toHaveBeenLastCalledWith(original);
    await expect(apply).toBeEnabled();

    await userEvent.click(canvas.getByRole("button", { name: "Redo" }));
    await expect(args.onSequenceChange).toHaveBeenCalledTimes(3);
    await expect(args.onCutListResult).toHaveBeenCalledTimes(3);
    await expect(apply).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Fit to view" }));
    for (const name of ["Opening title", "Watermark", "Outro"]) {
      await expect(
        await timeline.findByRole("button", { name: name + " Video only" }),
      ).toBeVisible();
    }
    // Keep the restored opening title visible in the published snapshot.
    const picture = canvas.getByRole("img", { name: "Sequence picture" });
    await waitFor(() => expect(pixel(picture, 25, 192)[1]).toBeGreaterThan(215), {
      timeout: 5_000,
    });
  },
};
