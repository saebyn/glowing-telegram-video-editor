import { useState } from "react";
import { action } from "storybook/actions";
import type { VideoClip } from "@/types";
import VideoSelectionPage from "./VideoSelectionPage";

export default {
  title: "Pages/VideoSelectionPage",
  component: VideoSelectionPage,
  tags: ["pages"],
  parameters: { layout: "fullscreen" },
  decorators: [(Story: () => React.ReactNode) => <div className="h-screen">{Story()}</div>],
};

export const Default = {
  args: {
    content: {
      sourceId: "sample-source",
      frameRate: { numerator: 24, denominator: 1 },
      title: "Test Video",
      video_url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
      durationFrames: 15_216, // 10 minutes, 34 seconds
      highlights: [
        {
          sourceFrame: 0,
          sourceOutFrame: 240,
          description: "This is a test highlight",
          reasoning: "This is the reasoning for the highlight",
        },
        {
          sourceFrame: 480,
          sourceOutFrame: 720,
          description: "This is another test highlight",
          reasoning: "This is the reasoning for the highlight",
        },
      ],
      attentions: [{ sourceFrame: 120, sourceOutFrame: 300, description: "Check the audio" }],
      transcription_errors: [{ sourceFrame: 175, description: "Unclear phrase" }],
      silences: [{ sourceFrame: 800, sourceOutFrame: 1100 }],
      chat_history: [{ sourceFrame: 192, username: "viewer", message: "Nice!" }],
      transcript: [],
    },
    onExport: action("Export"),
  },
};

const longSource = {
  ...Default.args.content,
  sourceId: "long-source",
  title: "Four-hour source review fixture",
  frameRate: { numerator: 60, denominator: 1 },
  video_url: "/source-review-fixture.m3u8",
  durationFrames: 864_000,
  highlights: [{ sourceFrame: 780_001, sourceOutFrame: 850_003, description: "Closing highlight" }],
  attentions: [{ sourceFrame: 782_000, sourceOutFrame: 827_000, description: "Review the outro" }],
  silences: [],
  transcription_errors: [],
  chat_history: [],
};

export const SparseLongSource = {
  args: { ...Default.args, content: longSource },
};

export const DenseChat = {
  args: {
    ...Default.args,
    content: {
      ...longSource,
      sourceId: "dense-chat",
      chat_history: [
        { sourceFrame: 18_000, username: "Early viewer", message: "Hello!" },
        ...Array.from({ length: 5_000 }, (_, index) => ({
          sourceFrame: 431_000 + index * 2,
          username: `Viewer ${index + 1}`,
          message: "Sample chat message",
        })),
      ],
    },
  },
};

export const ManyHighlights = {
  args: {
    ...Default.args,
    content: {
      ...Default.args.content,
      sourceId: "many-highlights",
      title: "Review a large highlight selection",
      frameRate: { numerator: 30, denominator: 1 },
      video_url: "/preview-fixtures/markers.m3u8",
      durationFrames: 120,
      highlights: Array.from({ length: 30 }, (_, index) => ({
        sourceFrame: index * 4,
        sourceOutFrame: (index + 1) * 4,
        description: `Highlight ${String(index + 1).padStart(2, "0")}`,
        reasoning: "A short suggested clip to review before adding it to the project.",
      })),
      attentions: [],
      transcription_errors: [],
      silences: [],
      chat_history: [],
      transcript: [],
    },
  },
};

export const EmbeddedReview = {
  ...ManyHighlights,
  decorators: [
    (Story: () => React.ReactNode) => (
      <div className="flex h-full flex-col">
        <header className="flex h-28 shrink-0 items-center bg-gray-700 px-6 text-white">
          Host navigation and review steps
        </header>
        <div className="min-h-0 flex-1">{Story()}</div>
      </div>
    ),
  ],
};

function DraftHost() {
  const [savedClips, setSavedClips] = useState<VideoClip[]>([]);
  const [revision, setRevision] = useState(0);
  const [open, setOpen] = useState(true);
  const [exportedClips, setExportedClips] = useState<VideoClip[]>([]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-3 bg-gray-100 p-3 dark:bg-gray-900">
        <button type="button" onClick={() => setOpen(!open)}>
          {open ? "Close review" : "Open review"}
        </button>
        <button type="button" onClick={() => setRevision((value) => value + 1)}>
          Reopen saved selection
        </button>
        <button
          type="button"
          onClick={() => {
            setSavedClips([]);
            setRevision((value) => value + 1);
          }}
        >
          Discard draft
        </button>
        <output aria-label="Saved clip count">{savedClips.length} saved clips</output>
        <details>
          <summary>Draft snapshot</summary>
          <pre className="max-h-40 max-w-full overflow-auto" aria-label="Saved selection snapshot">
            {JSON.stringify(savedClips)}
          </pre>
        </details>
        <details>
          <summary>Export request (draft retained)</summary>
          <pre
            className="max-h-40 max-w-full overflow-auto"
            aria-label="Exported selection snapshot"
          >
            {JSON.stringify(exportedClips)}
          </pre>
        </details>
      </header>
      <div className="min-h-0 flex-1">
        {open && (
          <VideoSelectionPage
            key={revision}
            content={{
              ...ManyHighlights.args.content,
              highlights: ManyHighlights.args.content.highlights.slice(0, 3),
            }}
            initialSelectedClips={savedClips}
            onSelectedClipsChange={setSavedClips}
            onExport={setExportedClips}
          />
        )}
      </div>
    </div>
  );
}

export const HostManagedSelection = {
  render: () => <DraftHost />,
};
