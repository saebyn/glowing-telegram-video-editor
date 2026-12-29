import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, within } from "storybook/test";
import SequencePreview, { type SequencePreviewProps } from "@/components/molecules/SequencePreview";
import { ProjectProvider } from "@/context/ProjectContext";
import harborDepartureThumbnail from "@/fixtures/sequence-harbor-departure.svg?no-inline";
import harborThumbnail from "@/fixtures/sequence-harbor.svg?no-inline";
import lighthouseThumbnail from "@/fixtures/sequence-lighthouse.svg?no-inline";
import { sampleFrameRate } from "@/fixtures/video";
import type { FrameRate, Sequence, SequenceSource, SequenceTrack, VideoClip } from "@/types";
import SequenceEditorPage, { type SequenceEditorPageProps } from "./SequenceEditorPage";

const harbor: VideoClip = {
  id: "harbor",
  sourceId: "harbor-recording",
  sourceFrameRate: sampleFrameRate,
  sourceDurationFrames: 1_000,
  sourceInFrame: 114,
  sourceOutFrame: 234,
  keyframeSrc: harborThumbnail,
};
const lighthouse: VideoClip = {
  id: "lighthouse",
  sourceId: "lighthouse-recording",
  sourceFrameRate: sampleFrameRate,
  sourceDurationFrames: 1_000,
  sourceInFrame: 501,
  sourceOutFrame: 621,
  keyframeSrc: lighthouseThumbnail,
};
// These workflows exercise authoring independently of preview media.
const harborSource: SequenceSource = {
  s3Location: "s3://sequence-fixtures/harbor.mp4",
  previewHlsUrl: "/fixtures/harbor.m3u8",
};
const lighthouseSource: SequenceSource = {
  s3Location: "s3://sequence-fixtures/lighthouse.mp4",
  previewHlsUrl: "/fixtures/lighthouse.m3u8",
};

type EditingHostArgs = SequenceEditorPageProps & {
  omitSequenceListener?: boolean;
  omitCutListListener?: boolean;
  projectRate?: FrameRate;
  startWithoutTracks?: boolean;
  omitPreview?: boolean;
  reopen?: boolean;
};

const meta = {
  title: "Pages/SequenceEditorPage",
  component: SequenceEditorPage,
  decorators: [
    (Story, { args }) => (
      <ProjectProvider frameRate={args.projectRate ?? sampleFrameRate}>
        <Story />
      </ProjectProvider>
    ),
  ],
  parameters: { layout: "fullscreen" },
  argTypes: {
    // Accept nested fixture URL args as well as edits in the Controls panel.
    initialSequence: { control: "object", type: { name: "object", value: {} } },
    clips: { control: "object", type: { name: "array", value: { name: "object", value: {} } } },
    sources: { control: "object", type: { name: "object", value: {} } },
    omitSequenceListener: { control: "boolean" },
    omitCutListListener: { control: "boolean" },
    projectRate: { control: "object", type: { name: "object", value: {} } },
    startWithoutTracks: { control: "boolean", name: "Start without tracks" },
    omitPreview: { control: "boolean", name: "Omit Preview" },
    reopen: { control: "boolean", name: "Reopen initial snapshot" },
  },
  args: {
    reopen: false,
    projectRate: sampleFrameRate,
    clips: [harbor, lighthouse],
    sources: { "harbor-recording": harborSource, "lighthouse-recording": lighthouseSource },
    titles: { harbor: "Harbor", lighthouse: "Lighthouse" },
  },
} satisfies Meta<EditingHostArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

const mainTrack: SequenceTrack = {
  id: "main",
  label: "Main",
  placements: [
    { id: "harbor-open", clipId: "harbor", sequenceStartFrame: 0 },
    {
      id: "harbor-close",
      clipId: "harbor",
      sequenceStartFrame: 240,
      sourceInOffsetFrames: 6,
      sourceOutOffsetFrames: 6,
    },
  ],
};

export const AssembleARoughCut: Story = {
  name: "Assemble a rough cut",
  parameters: {
    docs: {
      description: {
        story:
          "Hover Harbor and Departure in the Clip Pool to see stills from different ranges of the same source. The last Harbor placement reaches into Departure’s range and shows its still in the timeline. Drag the blue playhead grip in the ruler to scrub. Use the toolbar’s Zoom in button, then drag the playhead past the right edge to stop at the last visible sequence frame. Pan by dragging empty track space, scrolling horizontally, or using Shift+wheel. Pan left and Pan right in the toolbar move by half a view; Fit to view brings back the whole edit. The transport shows non-drop-frame timecode above the sequence frame. Forward and Rewind jump about one second, and Stop resets to zero. Press Space on the focused Play or Play reverse button to play or pause. Drag Lighthouse from the Clip Pool into the gap to preview where it fits, then drop it. Drag the last Harbor’s trailing edge to grow or shrink the sequence, or drop another clip to the right to extend it. Use Add transition on an empty edge in Placement Properties. Click an authored indicator to inspect it, or the strip below it to select its placement. Inspect a narrow or obscured transition from its owning edge. In Transition Properties, Apply the type and duration together or use Remove transition to clear the edge. With focus in the editor, press Left or Right Arrow to step the playhead one sequence frame. To assemble from scratch, turn on Start without tracks in Controls. Click Add track, then Undo to return to the empty state." +
          "\n\nSelect the last Harbor and press Ctrl/⌘+D to extend the edit with a duplicate, then Undo. Press Ctrl/⌘+C, point just inside the gap, and press Ctrl/⌘+V. If the copy would overlap, move to the exact start of the gap and click to place, or press Escape to cancel.",
      },
    },
  },
  args: {
    clips: [
      harbor,
      lighthouse,
      { ...harbor, id: "departure", sourceInFrame: 234, sourceOutFrame: 294 },
    ],
    sources: {
      "harbor-recording": {
        ...harborSource,
        frameThumbnails: [
          { sourceFrame: 114, url: harborThumbnail },
          { sourceFrame: 237, url: harborDepartureThumbnail },
        ],
      },
      "lighthouse-recording": lighthouseSource,
    },
    titles: { harbor: "Harbor", lighthouse: "Lighthouse", departure: "Departure" },
    // [120, 240) is uncovered. The Lighthouse clip has exactly 120 source frames.
    initialSequence: { tracks: [mainTrack] },
    onSequenceChange: fn(),
    onCutListResult: fn(),
  },
  render: renderEditingHost,
};

export const RearrangeALayeredEdit: Story = {
  name: "Rearrange a layered edit",
  parameters: {
    docs: {
      description: {
        story:
          "Turn on Split mode and hover over Lighthouse on Cutaways. The blade shows the exact sequence frame that a click will cut. Click Undo, then lock Cutaways and hover again to compare. Escape exits Split mode. Select Harbor on Main and Shift-click Lighthouse on Alternate. Use Inspect placement to switch whose ranges and trim controls the Inspector shows without clearing the selection. Press ] to move the selection one sequence frame later and extend the sequence. Press [ to move it back and restore the original end. Drag the selected Lighthouse up to Main and slightly to the right: the Lighthouse on Cutaways blocks Harbor’s proposed destination. Try again farther to the right so Harbor clears the blocker and extends the sequence. Drag the grip on Main to the top to give Harbor priority over Lighthouse without moving any placements within their tracks. Escape cancels a drag. Try Undo and Redo after an accepted edit, Rename track to change a display name, or Delete to remove the selection without closing leading or internal gaps.",
      },
    },
  },
  args: {
    initialSequence: {
      tracks: [
        {
          id: "cutaways",
          label: "Cutaways",
          placements: [
            {
              id: "lighthouse-open",
              clipId: "lighthouse",
              sequenceStartFrame: 0,
              sourceOutOffsetFrames: -60,
            },
          ],
        },
        {
          id: "main",
          label: "Main",
          placements: [
            {
              id: "harbor-bed",
              clipId: "harbor",
              sequenceStartFrame: 0,
              sourceOutOffsetFrames: 120,
            },
          ],
        },
        {
          id: "alternate",
          label: "Alternate",
          placements: [
            {
              id: "lighthouse-alternate",
              clipId: "lighthouse",
              sequenceStartFrame: 120,
              sourceInOffsetFrames: 6,
              sourceOutOffsetFrames: -6,
            },
          ],
        },
      ],
    },
    onSequenceChange: fn(),
    onCutListResult: fn(),
  },
  render: renderEditingHost,
};

function TransportOnlyPreview({ media: _media, ...transport }: SequencePreviewProps) {
  return <SequencePreview {...transport} />;
}

const emptySequence: Sequence = { tracks: [] };

function renderEditingHost({
  omitSequenceListener = false,
  omitCutListListener = false,
  projectRate: _projectRate,
  startWithoutTracks = false,
  omitPreview = false,
  reopen = false,
  ...args
}: EditingHostArgs) {
  return (
    <SequenceEditorPage
      {...args}
      key={`${reopen}:${startWithoutTracks}`}
      slots={{
        ...args.slots,
        preview: omitPreview ? null : (args.slots?.preview ?? TransportOnlyPreview),
      }}
      initialSequence={startWithoutTracks ? emptySequence : args.initialSequence}
      onSequenceChange={
        omitSequenceListener
          ? undefined
          : (next) => {
              args.onSequenceChange?.(next);
              window.dispatchEvent(
                new CustomEvent("sequence-editor:sequence-change", { detail: next }),
              );
            }
      }
      onCutListResult={
        omitCutListListener
          ? undefined
          : (result) => {
              args.onCutListResult?.(result);
              window.dispatchEvent(
                new CustomEvent("sequence-editor:cut-list-result", { detail: result }),
              );
            }
      }
      onSequenceInputError={(issues) => {
        args.onSequenceInputError?.(issues);
        window.dispatchEvent(new CustomEvent("sequence-editor:input-error", { detail: issues }));
      }}
    />
  );
}

// The local fixtures have constant-amplitude tones. The middle recording is
// twice as loud. The opening and closing placements reuse the same material.
export const CorrectOutputLevel: Story = {
  name: "Audio output leveling",
  parameters: {
    docs: {
      story: { autoplay: true },
      description: {
        story:
          "Lighthouse starts 6 dB below its original level. Play through both cuts and compare Original with Corrected. Drag a handle to reshape the ramp, or select either Harbor placement to adjust it independently.",
      },
    },
  },
  args: {
    clips: [
      { ...harbor, sourceInFrame: 0, sourceOutFrame: 240, sourceDurationFrames: 540 },
      { ...lighthouse, sourceInFrame: 0, sourceOutFrame: 240, sourceDurationFrames: 240 },
    ],
    sources: {
      "harbor-recording": {
        ...harborSource,
        mediaKind: "audio-video",
        previewHlsUrl: "./preview-fixtures/composition.m3u8",
        waveformPeaks: [0.125],
        waveformDurationFrames: 540,
      },
      "lighthouse-recording": {
        ...lighthouseSource,
        mediaKind: "audio-video",
        previewHlsUrl: "./preview-fixtures/markers.m3u8",
        waveformPeaks: [0.25],
        waveformDurationFrames: 240,
      },
    },
    initialSequence: {
      outputAudioChannels: 1,
      tracks: [
        {
          id: "main",
          label: "Main",
          placements: [
            { id: "opening", clipId: "harbor", sequenceStartFrame: 0 },
            {
              id: "louder",
              clipId: "lighthouse",
              sequenceStartFrame: 240,
              outputLevel: [
                { sourceFrameOffset: -20, volume: 1, extension: "leading" },
                { sourceFrameOffset: 0, volume: 10 ** (-6 / 20) },
                { sourceFrameOffset: 239, volume: 10 ** (-6 / 20) },
                { sourceFrameOffset: 259, volume: 1, extension: "trailing" },
              ],
            },
            { id: "closing", clipId: "harbor", sequenceStartFrame: 480 },
          ],
        },
      ],
    },
    onSequenceChange: fn(),
    onCutListResult: fn(),
  },
  render: (args) =>
    renderEditingHost({ ...args, slots: { preview: SequencePreview, clipPool: null } }),
  play: async ({ canvas, userEvent, viewMode }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Output level" }));
    const timeline = within(canvas.getByRole("region", { name: "Sequence timeline" }));
    const lighthouse = await timeline.findByRole("button", { name: "Lighthouse Audio and video" });
    // Activate the placement without starting a pointer drag.
    await fireEvent.click(lighthouse);
    const gain = await canvas.findByRole("slider", { name: "Output gain in dB" });
    await expect(gain).toHaveAttribute("aria-valuetext", "−6.0 dB");
    const lane = await canvas.findByRole("group", { name: "Output level envelope" });
    await expect(within(lane).getAllByRole("button")).toHaveLength(4);
    // The Controls panel can leave the entire lane below the fold.
    if (viewMode === "story") lane.scrollIntoView({ block: "nearest" });
  },
};
