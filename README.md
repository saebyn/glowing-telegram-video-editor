# Glowing Telegram Video Editor

## Overview

A React TypeScript component library for reviewing and editing video highlights, moments requiring attention, and transcription errors. Provides synchronized video/audio playback while reviewing AI-generated information.

This is part of the larger glowing-telegram tool: https://github.com/saebyn/glowing-telegram. This aims to provide an intuitive interface for vetting and correcting data to feed into an automated pipeline that posts edited stream VODs to YouTube.

### Goals

- Enable users to review, edit, and manage video highlights, attentions, and transcription errors efficiently
- Provide synchronized video/audio playback while reviewing AI-generated information
- Integrate seamlessly into the larger glowing-telegram tool ecosystem
- Ensure usability on various screen sizes, with a primary focus on desktop use

### Key Features

- **Video Review and Clip Selection**: Browse AI-generated highlights, attentions, and transcription errors with synchronized video playback
- **Interactive Timeline**: Color-coded markers for different event types with zoom/pan functionality
- **Clip Management**: Select, reorder, and trim video clips with drag-and-drop interface
- **Standalone Audio Controls**: Inline audio channel renaming and waveform visualization with optional seeking
- **Live Transcript**: Real-time transcript and chat history display synchronized with video playback
- **Keyboard Shortcuts**: Efficient navigation with keyboard controls for playback and seeking
- **HLS Video Support**: Built-in support for HLS streaming with HLS.js

### Design Decisions

- **Component-Based Architecture**: Modular design following atomic design principles (atoms, molecules, organisms, pages)
- **TypeScript First**: Full TypeScript support with exported types for all components
- **Integrated Workflow**: Designed to integrate directly into larger applications
- **Responsive Layout**: Primarily desktop-focused but adaptable to various screen sizes


## Installation

Install the package via npm:

```bash
npm install @saebyn/glowing-telegram-video-editor
```

Or via yarn:

```bash
yarn add @saebyn/glowing-telegram-video-editor
```

### Peer Dependencies

This library requires React 19.x as a peer dependency:

```bash
npm install react react-dom
```

### Importing Styles

Import the full CSS bundle (includes Tailwind utilities and custom styles):

```javascript
import '@saebyn/glowing-telegram-video-editor/styles.css';
```

If you manage Tailwind yourself and only need the custom (non-utility) styles:

```javascript
import '@saebyn/glowing-telegram-video-editor/custom-only.css';
```

Both stylesheets include the source timeline styles and `material-symbols/outlined.css` (Material Symbols icon font).

## Available Components

The library exports the following components:

- **`VideoSelectionPage`** - Main page component for video review and clip selection
- **`ProjectProvider`** - Supplies the project frame rate to sequence components without taking ownership of the edit
- **`ProjectClipPool`** - Pool of available clips that can be added to a timeline
- **`SequenceEditorPage`** - Editor for arranging clip placements, with session-owned Undo/Redo and optional `CutList` output
- **`ProjectClipPreview`** - Visual preview of individual video clips with thumbnails
- **`AudioChannelNameEditor`** - Inline editor for audio channel names
- **`WaveformDisplay`** - Canvas-based waveform visualization with seek support

## Component Usage

Pass positions and durations as whole frames. Positions are zero-based. Source review uses the source’s native frame rate. Wrap `SequenceEditorPage`, `useSequenceEditor` consumers, `ProjectClipPool`, and `ProjectClipPreview` in a `ProjectProvider` to supply the project frame rate.

### SequenceEditorPage

The host supplies `initialSequence`, `clips`, and `sources: SourcesById<SequenceSource>`,
a readonly, sparse record keyed by `VideoClip.sourceId`. The key is the source ID;
metadata values have no `id` field. Several clips can reference the same entry.
Supply source metadata as own properties; inherited properties are ignored.
Replace the record when updating metadata.

Each source value includes `s3Location`, the host's opaque render source
reference. The host decides what it means; it need not be a URL or a nonempty
string. Supply one of `previewHlsUrl` (direct HLS), `previewVideoUrl` (WebM
or MP4), or `previewImageUrl` (a still held over the clip's frame range).
An explicitly `audio-only` source can omit the HLS URL. A video rendition must
be seekable across the whole source and aligned to its elapsed time. It
can use a different resolution, encoding, or frame cadence. The library
does not derive the URL from `s3Location`. See the
[sequence preview target](docs/sequence-editor-design.md#sequence-preview-target).

The editing session opens `initialSequence` only on mount and owns the working
sequence and its Undo/Redo history. Rerendering with a different `initialSequence`
does not replace the edit. Change the React `key` when opening or reloading a
snapshot to reset history, selection, playhead, and other editor UI state. Keep
the key stable while editing; do not derive it from the latest edit or a save response.

Editing works without listeners. After a valid edit, Undo, or Redo commits,
`onSequenceChange` optionally receives the resulting sequence snapshot. Treat it
and the initial snapshot as immutable; copy before modifying either. The host
owns persistence, including when to save, retry, or report errors. Save results
are not fed back into the running session.

The separate optional `onCutListResult` listener receives the export result for
the same commit, after `onSequenceChange` when both are supplied. Check `result.ok`
before reading `result.cutList`. Both branches have `issues`; a failure has at least
one issue and does not reject a valid edit. Mounting, reopening, and actions that
do not change the working sequence emit neither edit notification.

`Sequence` derives its duration from the latest exclusive placement end
across video tracks, or zero when they contain no placements. The editing
session supplies that frame count to the Timeline,
Preview, and transport slots. Transitions do not extend it.
The default editor explains why output is unavailable and lets you jump to the
first reported gap or inspect a placement with a source issue, without editing
the sequence.

Use the optional `onSequenceInputError(issues)` callback on `SequenceEditorPage`
or `useSequenceEditor` to receive a nonempty list of `SequenceInputIssue`
diagnostics. It runs on invalid load or when those diagnostics change. Invalid
inputs (such as a missing referenced clip) block editing and playback until
corrected; recovery emits no callback. Reopen to replace an invalid initial snapshot.
Valid gaps, mixed frame rates, and unavailable render media can prevent `CutList`
export without blocking the editor.

You can add clips and refresh metadata for the same media in a running session
(for example, update thumbnails or switch to an aligned Preview rendition).
Reopen if you remove or re-trim an existing clip, replace its media, or change
the project frame rate. Supply a suitable snapshot at the new project rate or
with placement trim offsets adjusted to the new clip bounds as needed. The editor
does not rebase history or restore clip and source inputs on Undo/Redo.
An invalid history target is refused without consuming it.

Hosts can also call `compileCutList(sequence, clips, sources, frameRate)` directly
with `SourcesById<CutListSource>`. Supply `s3Location` and any overlay
`background` and `mediaKind` metadata. Full editor source records work too.
The compiler never needs preview URLs. A
referenced ID without an entry yields a `missing-source` issue. The compiler
describes the edit; final rendering is outside the library’s scope.

Standalone `SequenceTimeline` uses the same source record as the page.
Standalone `SequenceClipPool` only needs `mediaKind` and `frameThumbnails`
in its optional source record, and `ProjectClipPool` only uses `mediaKind`.

The page has five typed `slots`: `toolbar`, `clipPool`, `preview`, `inspector`, and
`timeline`. Unspecified slots use the defaults; `null` omits a slot and its pane
toggle. The default `SequencePreview` presents the current edit using the
supplied preview renditions, without requiring a successful `CutList`
compile. For HLS, supply a direct, finite, seekable media playlist aligned to source
elapsed time. Sequence Preview rejects multivariant playlists without
requesting their variants.
Playlist and segment requests must be accessible to the browser
(including CORS for cross-origin media), and the browser must support decoding
the rendition codecs through WebCodecs. Forward playback includes sound;
reverse playback is picture-only. You can wrap any default by forwarding its
props:

```tsx
import {
  PlacementProperties,
  ProjectProvider,
  SequenceEditorPage,
  SequenceInspector,
  type FrameRate,
  type Sequence,
  type SequenceEditorPageProps,
  type SequenceInspectorProps,
} from "@saebyn/glowing-telegram-video-editor";

function CustomInspector({ inspection }: SequenceInspectorProps) {
  return (
    <aside>
      <p>Project notes</p>
      {inspection.kind === "placement" && inspection.selection.length === 1
        ? <PlacementProperties {...inspection.properties} />
        : <SequenceInspector inspection={inspection} />}
    </aside>
  );
}

type OpenedSequence = {
  // Assigned by the host when it opens a snapshot, not when a save finishes.
  sessionKey: string;
  snapshot: Sequence;
  frameRate: FrameRate;
};

function EditSequence({
  opened,
  clips,
  sources,
}: Pick<SequenceEditorPageProps, "clips" | "sources"> & { opened: OpenedSequence }) {
  return (
    <ProjectProvider frameRate={opened.frameRate}>
      <SequenceEditorPage
        key={opened.sessionKey}
        initialSequence={opened.snapshot}
        clips={clips}
        sources={sources}
        slots={{ inspector: CustomInspector, preview: null }}
      />
    </ProjectProvider>
  );
}
```

For a custom layout, place the key on the component that calls
`useSequenceEditor`, not on an individual slot. Call the hook once and give the exported
components their corresponding props (`toolbarProps`, `clipPoolProps`,
`previewProps`, `inspectorProps`, and `timelineProps`). `SequenceWorkspace`
accepts rendered pane nodes. Render `notices` where appropriate and bind
`handleEditorKeyDown` on a focusable editor root to opt in to shortcuts.
For a replacement Timeline, `previewTransitionResize` and `resizeTransition`
both take `{ transitionId, durationFrames }` for an existing Fade or Dissolve.
Preview returns `"valid"`, `"blocked"`, or `"conflict"` without emitting an
edit. `resizeTransition` checks the current transition again before committing
a duration change. See **Resize a transition** in the Storybook composition examples.
The default Timeline registers its viewport actions with the session. A replacement
can call `timelineProps.registerNavigation?.({ panLeft, panRight, fitToView })`
when mounted and return its cleanup function from the effect. Register only supported
actions; `toolbarProps.navigation` exposes just those actions to the Toolbar.
To expose zoom, register `zoomOut` or `zoomIn` as `{ run, disabled }` and update the
registration when availability changes. A standalone `SequenceTimeline` does not
render its own zoom buttons.

#### Apply a preset as one edit

Use `applySequenceEdit` from `useSequenceEditor` or a custom toolbar to
change several tracks together. The host chooses the preset and supplies
its clips. The editor calls the transform synchronously with a copy of the
latest working sequence, including edits made before React rerenders.

```tsx
import {
  SequenceToolbar,
  type SequenceToolbarProps,
} from "@saebyn/glowing-telegram-video-editor";

function TitleToolbar(props: SequenceToolbarProps) {
  const { applySequenceEdit } = props;
  return (
    <>
      <SequenceToolbar {...props} />
      <button
        type="button"
        disabled={!applySequenceEdit || !props.addOverlayTrack}
        onClick={() =>
          applySequenceEdit?.((current) => ({
            ...current,
            tracks: [
              {
                id: crypto.randomUUID(),
                label: "Titles",
                kind: "overlay",
                placements: [
                  { id: crypto.randomUUID(), clipId: "title", sequenceStartFrame: 0 },
                  { id: crypto.randomUUID(), clipId: "watermark", sequenceStartFrame: 240 },
                ],
              },
              ...current.tracks,
            ],
          }))
        }
      >
        Apply titles
      </button>
    </>
  );
}
```

Pass `slots={{ toolbar: TitleToolbar }}` to `SequenceEditorPage`. This example
assumes the clip pool contains both IDs and the title fits before frame 240.
See [Examples → Sequence editor preset](src/components/pages/SequenceEditorPreset.stories.tsx)
in Storybook for a preset that also appends an outro with a fade.

Return the complete proposed sequence or `null` to cancel. A successful call
returns `true`, adds one Undo step, clears Redo and calls each supplied edit
listener once. Redo restores that snapshot without running the transform again.
Cancellation, an unchanged result, a blocked edit or an invalid layout returns
`false` and leaves history and listeners untouched. Existing track locks protect
placements. Gaps and other export-only issues still reach `onCutListResult`.
Load assets before calling the action and keep the transform free of side effects.

**Migrating from the controlled editor:** Rename the `sequence` prop or hook
option to `initialSequence`. Remove the acknowledgement loop; if you keep a
listener, use it to observe commits or save snapshots. Omitting the listener
no longer makes the editor read-only. A custom Timeline must replace
`toggleTrackLock(trackId)` with `setTrackLocked(trackId, locked)`, passing `true`
to lock or `false` to unlock. Repeating a request for the same state does nothing.

Click a placement to select it, Shift-click to toggle it in the selection, or click empty
track space to clear the selection. Drag a placement to preview its exact destination.
Dragging a selected placement moves the selection together, or none of it if any
destination is blocked. A valid move can grow or shrink the sequence.
Use **Delete** to remove the selected placements in one edit. It does not close
leading or internal gaps, remove tracks, or remove reusable clips from the pool.
Use **Split** to divide all placements that strictly span the playhead when
their source and project rates match. Use **Split mode** to cut only the placement
under the pointer without seeking or changing the selection. Escape exits the mode.
**Undo** and **Redo** navigate committed edits.
**Rename track** edits a track’s display name without changing its placements or order.
**Add track** creates an empty top track. Remove is offered only for an empty track
when another track remains. A sequence can start with no tracks.
Drag a track's reorder grip to change its output priority. **Lock** protects the
track's placements from edits without changing their output or preventing inspection,
renaming, or reordering.
Drag a clip from the pool to preview where it would land. Drop it onto an existing track
to fill a gap or extend the sequence.

The **Inspector** shows one selected placement’s effective source in/out and
sequence start/end in **Placement Properties**. With multiple placements selected,
use **Inspect placement** to switch which placement the fields show and edit without
changing the selection. At matching frame rates, drag
either placement edge to trim it in place, or enter a precise trailing trim in the
Inspector’s **Source out** field. Trim handles remain available after
adding fades: fades stay attached to their edges at the same duration, even if the
trim makes them overlap or leaves a placement shorter than its fade. A valid trailing
trim can grow or shrink the sequence. In Placement Properties, use
**Add transition** on an empty edge to add an entry or reveal fade of half a
second (rounded to sequence frames and capped at the placement's duration).
Use **Inspect transition** on an occupied edge or click its timeline indicator
to see **Transition Properties**. Choose **Fade** or **Dissolve**
and enter the duration in sequence frames; **Apply** submits both together.
**Remove transition** clears that edge and returns to Placement Properties.
On the timeline, transition indicators cover
the top of the track at their actual time span. Click or drag the strip below
to select or move the placement. Drag a separate grip to resize an authored
fade or dissolve without moving its cut. An odd dissolve puts its extra
frame after the cut. Empty edges have no transition grips. Use the owning
edge in **Placement Properties** to inspect a short or obscured transition.
Hosts store transitions on placements as
`transitionIn` on the leading edge or `transitionOut` on the trailing edge,
with `{ id, kind, durationFrames }`. Split keeps each transition's ID and
duration at its original edge. For a dissolve, the timeline shows the window
centered on the cut and **Transition Properties** shows the contributing
footage beyond each placement trim.

The `CutList` compiler resolves the uppermost visible video placements and omits
fully covered transitions. It exports a two-source fade or dissolve as a
single `transitionIn: { type: "fade", duration }` on the incoming section.
It extends the exported source ranges to cover the overlap, preserving
placement trims, sequence duration, and output-level keyframe positions.
Supply `sourceDurationFrames` when a transition needs footage beyond the
known out point. If the compiler cannot establish that both sources cover
the full window, or another visible cut interrupts it, the editor keeps the
edit and reports why export is unavailable. See the
[transition mapping](docs/sequence-editor-design.md#cutlist-boundary).

#### Overlay track

Choose **Add overlay track**, then drag a clip from the pool or another track.
The editor keeps this one track above the video tracks. Its placements can
touch but cannot overlap each other. Moving a placement onto it keeps its
trims, transitions and gain points. Only its picture contributes there.
Moving it back to a video track reactivates the saved sound and transitions.

For example, this sequence places a half-second iris over a shot at 60 fps.

```ts
const rate = { numerator: 60, denominator: 1 };
const clips = [
  { id: "shot", sourceId: "shot", sourceFrameRate: rate, sourceInFrame: 0, sourceOutFrame: 5400 },
  { id: "iris", sourceId: "iris", sourceFrameRate: rate, sourceInFrame: 0, sourceOutFrame: 30 },
];
const sources = {
  shot: { s3Location: "shot.mp4", previewHlsUrl: "/shot.m3u8" },
  iris: { s3Location: "iris.mov", previewVideoUrl: "/iris.webm" },
};
const sequence: Sequence = {
  tracks: [
    { id: "graphics", label: "Graphics", kind: "overlay",
      placements: [{ id: "opening", clipId: "iris", sequenceStartFrame: 0 }] },
    { id: "video", label: "Program",
      placements: [{ id: "scene", clipId: "shot", sequenceStartFrame: 0 }] },
  ],
};
const result = compileCutList(sequence, clips, sources, rate);
```

The shot keeps its full 5,400 frames. The compiler adds an `overlayTracks`
entry for the iris starting at frame 0. Overlay timing never fills a gap or
extends the output. Each overlay needs a picture. A source declared
`audio-only` on this track produces an `audio-only-overlay` export issue.

For native transparency, supply a rendition that preserves alpha. Set
`background: "colorkey"` on a source to key black and draw the remaining
pixels at 80% opacity when used on the overlay track. For a still, use
`previewImageUrl` and give the host's render reference a matching timed
source for the requested frame range. The library does not encode stills.

See **Examples → Overlay track** in Storybook for an animated iris, a
transparent title and a watermark with a live black-key toggle. Expand
**Inspect compiled CutList** to see how edits affect the output.

#### Thumbnails and workspace

Supply `frameThumbnails: [{ sourceFrame, url }]` on a source to show the same
collection in clip pool hover previews and timeline strips. Use zero-based frames
at the source’s native rate. The pool shows the frames in the reusable clip’s range,
in source order, or keeps its static thumbnail when none qualify. The timeline uses
the placement’s effective range, including trims beyond the reusable clip’s bounds.
Both ranges include the in point and exclude the out point. Thumbnails do not
affect compilation.
Optional source `mediaKind` values (`video-only`, `audio-only`, `audio-video`) label
clips in the pool and on the timeline. Omit `mediaKind` for a neutral appearance.

Drag the workspace separators to resize panes. Use the toolbar toggles to hide or show
the pool, Preview, Inspector, or timeline. These changes are session-only.

Click the ruler or drag the playhead to seek. Forward, reverse, and pause work even while
the media preview is disconnected. Transport and selection do not emit edits.
Drag empty track space, scroll horizontally, or use Shift+wheel to pan before or
beyond the edit. The toolbar’s **Pan left** and **Pan right** move by half the
visible span. **Zoom out** and **Zoom in** change the scale, and **Fit to view**
brings the whole edit into view from frame zero. These controls don't move the
playhead or change the edit.
With focus in the editor (outside text and number fields), Left and Right Arrow step the
playhead one sequence frame. The `[` and `]` keys nudge selected placements earlier or later.

In Storybook, try **Assemble a rough cut** for single-track edits and **Rearrange a layered edit**
for cross-track moves and deletion.

#### Output level

Open **Output level** and select a placement, or drag across the lane to select a
range. Drag the line or use the Inspector to adjust gain from −60 to +6 dB.
**Mute** silences the selection and **Unmute** restores its previous levels.
Double-click to add a point. Drag a handle across a cut to move the ramp, or
use the arrow keys to adjust time and gain. **Snap** applies to range selection
and leaves point motion free. **Original** bypasses the correction for preview
only. Switch back to **Corrected** to hear the output. Try both in the
**Audio output leveling** story under **Pages / SequenceEditorPage**. It opens
with the middle placement selected and its −6 dB correction visible.

A completed drag creates one undo step and emits one sequence change. Save the
returned `Sequence` with each placement's optional `outputLevel`. Repeated uses
of a clip have independent corrections. Each point stores linear `volume` (1 is
unity, 0 is silence) and a signed `sourceFrameOffset` from the untrimmed clip's
`sourceInFrame` at its native frame rate. Preserve the optional `extension`
and `unmutedVolume` fields so ramps can cross cuts and mute remains reversible.

For a waveform, supply `waveformPeaks` (absolute peaks from 0 to 1 sampled
uniformly across the whole source) and `waveformDurationFrames` (native frames)
on each `SequenceSource`. Level editing works without waveform data.

Set `Sequence.outputAudioChannels` to the intended channel count (1–64,
default 2). For example, use 4 to retain all four channels of a four-channel
mix. The compiler converts the curve to output-frame keyframes in
`CutList.audioMixing` and routes each channel to itself with the same gain.
It omits mixing when the level stays at unity. Forward these routes to the
renderer. The curve applies to the combined output, including during fades.

### VideoSelectionPage

The main component for reviewing video content with AI-generated highlights, attentions, and transcription errors. Provides synchronized playback, timeline visualization, and clip selection.

The page fills its parent's height. Give the parent a defined height, such as the
remaining space in a full-height application layout. Selected clips occupy a
separate scrollable pane beside the review on wide screens and below it on
narrower screens. **Select all highlights** adds the remaining highlight ranges
without replacing existing selections or their edited bounds.

**Props:**

```typescript
interface VideoSelectionPageProps {
  content: VideoMetadata;
  initialSelectedClips?: readonly VideoClip[];
  onSelectedClipsChange?: (clips: VideoClip[]) => void;
  onExport?: (clips: VideoClip[]) => void;
}
```

The review session opens `initialSelectedClips` only on mount (or when the
source ID changes) and owns the working selection. To restore, replace, or
explicitly discard a draft for the same source, change the React `key` and
supply the desired snapshot (an empty array for discard). Keep the key stable
while editing; do not derive it from selection changes or save responses.

`onSelectedClipsChange` receives the resulting snapshot after a selection
mutation, including range edits, reordering, and clearing. Editing works
without a listener. Opening a snapshot, an unchanged action, and requesting
export do not emit a selection change. Treat supplied and emitted snapshots
as immutable. The host owns persistence, including failures and retries.

Restoration preserves clip IDs, source-native frame ranges, and ordering.
Clips for another source or frame grid, duplicate IDs, and invalid ranges
are not applied. If a snapshot contains unavailable clips, the review warns
the user and blocks export until the selection is corrected or the unavailable
clips are discarded. Editing the valid selection also discards unavailable
entries. No source ranges are silently clamped or converted. The source's
current duration determines whether a range is valid.

`onExport` requests export of the current selection without clearing it. Only
the host knows whether export succeeded; it can reopen an empty selection
after success if desired.

**Example:**

```jsx
import { VideoSelectionPage } from '@saebyn/glowing-telegram-video-editor';
import '@saebyn/glowing-telegram-video-editor/styles.css';

function App() {
  const videoData = {
    sourceId: "my-stream",
    frameRate: { numerator: 60, denominator: 1 },
    title: "My Gaming Stream",
    video_url: "https://example.com/video.m3u8",
    durationFrames: 216_000, // 1 hour at 60 fps
    highlights: [],
    attentions: [],
    transcription_errors: [],
    silences: [],
    chat_history: [],
    transcript: []
  };

  const handleExport = (clips) => {
    console.log('Exporting clips:', clips);
    // Send clips to your backend
  };

  return (
    <VideoSelectionPage 
      content={videoData}
      onExport={handleExport}
    />
  );
}
```

**Features:**
- Synchronized video player with HLS support
- Source timeline with labeled lanes for highlights, attention flags, silence, transcription errors, and chat activity
- Scroll or use the zoom controls to zoom; drag a lane to pan, or choose **Fit full source** to reset
- Live transcript and chat history display
- Shift-click a source timeline marker to add its range to the clip selection
- **Follow playback** scrolls the chat and transcript logs, not the source timeline
- "Clip Silences" button — automatically selects clips from gaps in silence data
- Export selected clips for rendering
- Keyboard shortcuts for playback control (see table below)

**Keyboard Shortcuts:**

| Key | Action |
|-----|--------|
| `1` | Seek to beginning (0:00) |
| `Space` | Toggle play/pause |
| `ArrowLeft` | Seek back one source frame |
| `ArrowRight` | Seek forward one source frame |
| `Shift+ArrowLeft` | Seek back about one second on the source grid |
| `Shift+ArrowRight` | Seek forward about one second on the source grid |

### ProjectClipPool

A pool of available video clips that can be dragged to a timeline.

**Props:**

```typescript
interface ProjectClipPoolProps {
  clips: VideoClip[];                    // Available clips
  thumbnails: Record<string, string>;    // Thumbnail URLs by clip ID
  keyframes: Record<string, string[]>;   // Keyframe URLs for hover animation
  titles: Record<string, string>;        // Custom titles by clip ID
  clipWidth?: string;                    // Width of each clip preview
  clipHeight?: string;                   // Height of each clip preview
  onClipSelect?: (clipId: string, selected: boolean) => void;
  onTitleUpdate?: (clipId: string, newTitle: string) => void;
  onDragStart?: (clipIds: string[]) => void;
  showCheckboxes?: boolean;
}
```

**Example:**

```jsx
import { ProjectClipPool, ProjectProvider } from '@saebyn/glowing-telegram-video-editor';

function ClipManager() {
  const frameRate = { numerator: 60, denominator: 1 };
  const source = { sourceId: 'stream', sourceFrameRate: frameRate };
  const clips = [
    { ...source, id: 'clip1', sourceInFrame: 0, sourceOutFrame: 1800 },
    { ...source, id: 'clip2', sourceInFrame: 3600, sourceOutFrame: 5400 }
  ];

  const thumbnails = {
    'clip1': 'https://example.com/thumb1.jpg',
    'clip2': 'https://example.com/thumb2.jpg'
  };

  return (
    <ProjectProvider frameRate={frameRate}>
      <ProjectClipPool
        clips={clips}
        thumbnails={thumbnails}
        keyframes={{}}
        titles={{ 'clip1': 'Introduction', 'clip2': 'Highlights' }}
        showCheckboxes
        onClipSelect={(id, selected) => console.log(id, selected)}
      />
    </ProjectProvider>
  );
}
```

### ProjectClipPreview

Visual preview component for individual video clips with thumbnail and duration display.

The `onSelect` prop and `showCheckbox` use a discriminated union — `onSelect` is required when `showCheckbox: true` and unavailable otherwise.

**Props:**

```typescript
type ProjectClipPreviewProps = {
  id: string;
  thumbnailUrl: string;
  keyframeUrls: string[];              // URLs for hover animation
  title?: string;
  durationFrames: number;              // Clip length in project frames
  width: string;
  height: string;
  onTitleUpdate?: (id: string, newTitle: string) => void;
  forceShowOverlay?: boolean;          // Force the overlay to be visible
} & (
  | { showCheckbox: true; onSelect: (id: string, selected: boolean) => void }
  | { showCheckbox?: false }
)
```

> **Note:** Title editing is triggered via `window.prompt()` (a native browser dialog), not inline editing.

**Example:**

```jsx
import { ProjectClipPreview, ProjectProvider } from '@saebyn/glowing-telegram-video-editor';

function ClipCard() {
  return (
    <ProjectProvider frameRate={{ numerator: 60, denominator: 1 }}>
      <ProjectClipPreview
        id="clip1"
        thumbnailUrl="https://example.com/thumb.jpg"
        keyframeUrls={[]}
        title="Epic Moment"
        durationFrames={2700}
        width="200px"
        height="150px"
        showCheckbox={false}
      />
    </ProjectProvider>
  );
}
```

### AudioChannelNameEditor

Inline editable component for audio channel names with click-to-edit functionality.

**Props:**

```typescript
interface AudioChannelNameEditorProps {
  name: string;                        // Current channel name
  onNameChange: (name: string) => void;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;                  // Default: 50
}
```

**Example:**

```jsx
import { AudioChannelNameEditor } from '@saebyn/glowing-telegram-video-editor';

function AudioChannelRow() {
  const [channelName, setChannelName] = useState('Game Audio');

  return (
    <AudioChannelNameEditor
      name={channelName}
      onNameChange={setChannelName}
      placeholder="Channel Name"
    />
  );
}
```

### WaveformDisplay

Canvas-based waveform visualization with an optional interactive playhead and keyboard navigation.

**Props:**

```typescript
interface WaveformDisplayProps {
  waveformData: WaveformData;
  width?: number;                      // Default: 400
  height?: number;                     // Default: 80
  playheadFrame?: number;              // Current sequence frame
  color?: string;                      // Waveform color, default: "#3b82f6"
  playheadColor?: string;              // Playhead color, default: "#ef4444"
  onSeek?: (sequenceFrame: number) => void;
}
```

When `onSeek` is provided, the component is focusable and supports keyboard navigation: `ArrowLeft`/`ArrowRight` move by about 5% of `waveformData.durationFrames`, snapped to whole frames with a minimum step of one. Standalone waveforms do not need a provider; they only use frame counts and positions, not elapsed-time labels.

## TypeScript Types

The library exports all TypeScript types for use in your application:

```typescript
import type {
  FrameRate,
  SequenceLayout,
  SequenceClipPlacement,
  VideoMetadata,
  RawVideoMetadata,
  VideoClip,
  Section,
  RawSection,
  AudioChannel,
  PreviewSettings,
  WaveformData,
  TranscriptSegment,
  RawTranscriptSegment,
  ChatMessage,
  RawChatMessage,
  LogEvent
} from '@saebyn/glowing-telegram-video-editor';
```

### Key Types

**`FrameRate`**: Frames per second as a ratio. Use `{ numerator: 60, denominator: 1 }` for 60 fps or `{ numerator: 30_000, denominator: 1001 }` for NTSC 29.97 fps.

**`VideoMetadata`**: Parsed video metadata for frontend components.
- `sourceId`: Host-defined identity of the source
- `frameRate`: Native source frame rate
- `title`: Video title
- `video_url`: HLS stream URL
- `durationFrames`: Number of native frames in the source
- `highlights`, `attentions`, `transcription_errors`, `silences`: Arrays of `Section`
- `chat_history`: Array of `ChatMessage`
- `transcript`: Array of `TranscriptSegment`

**`RawVideoMetadata`**: Raw video metadata as received from the API. Fields differ from `VideoMetadata`:
- `sourceId` and `frameRate` identify the source and its native grid, just as in `VideoMetadata`
- `length` and raw event timestamps are ISO 8601 duration strings
- Sections are `RawSection[]`, chat is `RawChatMessage[]`, transcript is `RawTranscriptSegment[]`

Use `parseContent(rawMetadata)` from the package to convert ISO durations to the nearest source frame before passing data to components.

**`Section`**: A native range or point event within a source.
- `sourceFrame`: Inclusive first frame. Chat and transcript events also use `sourceFrame`.
- `sourceOutFrame?`: Exclusive out point, omitted for point events
- `category?`, `description?`, `reasoning?`: Optional metadata

**`VideoClip`**: A selection within one source.
- `id`: Unique identifier
- `sourceId`, `sourceFrameRate`: Source identity and native rate
- `sourceInFrame`, `sourceOutFrame`: Inclusive in point and exclusive out point on the native grid
- `sourceDurationFrames?`: Native source length, if available, to limit out-point extensions
- `keyframeSrc?`: Optional thumbnail URL

**`AudioChannel`**: Audio channel configuration.
- `id`: Channel identifier
- `name`: Display name
- `level`: Audio level (`0.0` to `1.0`)
- `muted`: Whether channel is muted

## Upgrading from 0.5.x

When upgrading to 0.6.0, pass editor positions and durations as whole frames instead of milliseconds or seconds.

- **Removed components (breaking):** `ProjectClipTimeline` and `VideoPreview` are no longer exported. Use `SequenceEditorPage` to edit explicit clip placements. `SequencePreview` does not play a host-rendered HLS stream; provide that playback UI in the host. `AudioChannelNameEditor` and `WaveformDisplay` remain available independently.

- **Source review:** Supply `sourceId` and the native `frameRate` in the metadata. If you build `VideoMetadata` directly, replace `length` with `durationFrames` and parsed event timestamps with `sourceFrame` and, for ranges, `sourceOutFrame`. Raw ISO 8601 durations still work with `parseContent`.
- **Clips:** Replace `start` and `end` with `sourceInFrame` and `sourceOutFrame`. Include `sourceId` and `sourceFrameRate`, and keep these bounds at the source rate even when the project uses a different rate.
- **Sequence and waveforms:** Supply the project rate through `ProjectProvider` for the sequence editor. Replace waveform `playheadPosition` with `playheadFrame` and `waveformData.duration` with `waveformData.durationFrames`. `ProjectClipPreview` takes `durationFrames` instead of `durationSeconds`.

To migrate a whole-millisecond value, use `millisecondsToFrame(milliseconds, frameRate)` with the rate for that field. It rounds to the nearest frame, with ties toward the higher frame, like `parseContent`. For exact timestamps with sub-millisecond precision, retain the original ISO 8601 duration when using `parseContent`.

For an ordered, gapless edit, `layoutSequence(clips, frameRate)` returns the project rate, total `durationFrames`, and each placement's `sequenceStartFrame`, project `durationFrames`, and original clip. Preserve the original source in and out points rather than recalculating them from rounded project durations. For an explicit multi-track sequence, use `compileCutList` instead.

## Development

See the [development guide](docs/development.md) for setup, repository layout, commands, Storybook, packaging, and releases.

## License

This project is licensed under the AGPL-3.0 License - see the [LICENSE](LICENSE) file for details.
