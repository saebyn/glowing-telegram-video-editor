import { useMemo, useRef, useState } from "react";
import Button from "@/components/atoms/Button";
import Heading from "@/components/atoms/Heading";
import ClipSelectionDialog from "@/components/molecules/ClipSelectionDialog";
import EditableTimestampedEventLog from "@/components/molecules/EditableTimestampedEventLog";
import TimestampedEventLog from "@/components/molecules/TimestampedEventLog";
import TimeTable from "@/components/molecules/TimeTable";
import VideoPlayer, { type VideoPlayerRef } from "@/components/molecules/VideoPlayer";
import Viewport from "@/components/molecules/Viewport";
import Sidebar from "@/components/organisms/Sidebar";
import SourceTimeline from "@/components/organisms/SourceTimeline";
import useKeyboardShortcuts from "@/hooks/useKeyboardShortcuts";
import type { ChatMessage, Section, TranscriptSegment, VideoClip, VideoMetadata } from "@/types";
import { isValidSourceRange } from "@/utils/clipPlacements";
import findGaps from "@/utils/findGaps";
import { isValidFrameRate, secondsToFrame, snapFrame } from "@/utils/frames";

export interface VideoSelectionPageProps {
  content: VideoMetadata;
  /** Snapshot opened on mount. Change the React key to reopen or discard it. */
  initialSelectedClips?: readonly VideoClip[];
  /** Receives the resulting working selection after each committed user edit. */
  onSelectedClipsChange?: (clips: VideoClip[]) => void;
  /** Explicit export request; does not clear the working selection. */
  onExport?: (clips: VideoClip[]) => void;
}

/** Never reinterpret a saved range on a different source frame grid. */
function clipsForSource(clips: readonly VideoClip[], content: VideoMetadata): VideoClip[] {
  const seen = new Set<string>();
  return clips.filter((clip) => {
    if (
      clip.sourceId !== content.sourceId ||
      seen.has(clip.id) ||
      !clip.sourceFrameRate ||
      !isValidFrameRate(clip.sourceFrameRate) ||
      !isValidFrameRate(content.frameRate) ||
      !isValidSourceRange(clip, content.durationFrames) ||
      BigInt(clip.sourceFrameRate.numerator) * BigInt(content.frameRate.denominator) !==
        BigInt(content.frameRate.numerator) * BigInt(clip.sourceFrameRate.denominator)
    ) {
      return false;
    }
    seen.add(clip.id);
    return true;
  });
}

function sameClip(a: VideoClip, b: VideoClip): boolean {
  return (
    a.id === b.id &&
    a.sourceId === b.sourceId &&
    a.sourceInFrame === b.sourceInFrame &&
    a.sourceOutFrame === b.sourceOutFrame &&
    a.sourceFrameRate.numerator === b.sourceFrameRate.numerator &&
    a.sourceFrameRate.denominator === b.sourceFrameRate.denominator &&
    a.sourceDurationFrames === b.sourceDurationFrames &&
    a.keyframeSrc === b.keyframeSrc
  );
}

const SILENCE_CLIP_THRESHOLDS = {
  gapSeconds: 30,
  sectionSeconds: 60,
};

export default function VideoSelectionPage(props: VideoSelectionPageProps) {
  return <SourceReview key={props.content.sourceId} {...props} />;
}

function SourceReview({
  content,
  initialSelectedClips = [],
  onSelectedClipsChange,
  onExport,
}: VideoSelectionPageProps) {
  const [playheadFrame, setPlayheadFrame] = useState(0);
  const [followPlayback, setFollowPlayback] = useState(true);
  const videoPlayerRef = useRef<VideoPlayerRef>(null);
  const [workingClips, setWorkingClips] = useState<VideoClip[]>(() => [...initialSelectedClips]);
  const selectedClips = useMemo(() => clipsForSource(workingClips, content), [workingClips, content]);
  const unavailableCount = workingClips.length - selectedClips.length;

  const { sourceId, frameRate, durationFrames } = content;

  function commitSelection(next: VideoClip[], discardUnavailable = false) {
    if (
      !(discardUnavailable && unavailableCount > 0) &&
      next.length === selectedClips.length &&
      next.every((clip, index) => sameClip(clip, selectedClips[index]))
    ) {
      return;
    }
    setWorkingClips(next);
    onSelectedClipsChange?.(next);
  }

  function handleSeekToFrame(sourceFrame: number) {
    videoPlayerRef.current?.seekTo(sourceFrame);
  }

  function clipFromSection(section: Section): VideoClip | null {
    const sourceInFrame = snapFrame(section.sourceFrame, durationFrames);
    const sourceOutFrame = snapFrame(
      section.sourceOutFrame ?? sourceInFrame + secondsToFrame(10, frameRate),
      durationFrames,
    );
    if (sourceOutFrame <= sourceInFrame) return null;
    return {
      id: `${sourceId}:section:${sourceInFrame}-${sourceOutFrame}`,
      sourceId,
      sourceFrameRate: frameRate,
      sourceDurationFrames: durationFrames,
      sourceInFrame,
      sourceOutFrame,
    };
  }

  function appendClips(clips: VideoClip[]) {
    const ids = new Set(selectedClips.map((clip) => clip.id));
    const additions = clips.filter((clip) => {
      if (ids.has(clip.id)) return false;
      ids.add(clip.id);
      return true;
    });
    if (additions.length > 0) commitSelection([...selectedClips, ...additions]);
  }

  function appendSectionToClips(section: Section) {
    const clip = clipFromSection(section);
    if (clip) appendClips([clip]);
  }

  const highlightClips = content.highlights.map(clipFromSection).filter((clip) => clip !== null);
  const selectedIds = new Set(selectedClips.map((clip) => clip.id));
  const allHighlightsSelected = highlightClips.every((clip) => selectedIds.has(clip.id));

  function handleCopyPoint(point: "sourceInFrame" | "sourceOutFrame") {
    return (id: string) => {
      commitSelection(
        selectedClips.map((clip) => {
          if (clip.id === id) {
            const frame = snapFrame(playheadFrame, durationFrames);
            if (
              frame !== clip[point] &&
              (point === "sourceInFrame" ? frame < clip.sourceOutFrame : frame > clip.sourceInFrame)
            ) {
              return { ...clip, [point]: frame };
            }
          }
          return clip;
        }),
      );
    };
  }

  useKeyboardShortcuts({
    "1": () => handleSeekToFrame(0),
    " ": () => videoPlayerRef.current?.togglePlay(),
    ArrowLeft: () => handleSeekToFrame(playheadFrame - 1),
    ArrowRight: () => handleSeekToFrame(playheadFrame + 1),
    "Shift+ArrowLeft": () => handleSeekToFrame(playheadFrame - secondsToFrame(1, frameRate)),
    "Shift+ArrowRight": () => handleSeekToFrame(playheadFrame + secondsToFrame(1, frameRate)),
  });

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-gray-100 dark:bg-gray-800">
      <Sidebar content={content} onSeekToFrame={handleSeekToFrame} playheadFrame={playheadFrame} />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col xl:flex-row">
        <main className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
          <Heading level={1} id="top">
            {content.title}
          </Heading>

          {unavailableCount > 0 && (
            <div
              role="alert"
              className="my-2 rounded-sm bg-amber-100 p-2 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
            >
              <p>
                {unavailableCount} saved clip(s) are invalid or belong to a different source.
                Reopen a corrected selection or discard the unavailable clips. Editing the valid
                selection will also discard the unavailable entries.
              </p>
              <Button onClick={() => commitSelection(selectedClips, true)}>
                Discard unavailable clips
              </Button>
            </div>
          )}

          <Viewport
            videoPlayer={
              <VideoPlayer
                ref={videoPlayerRef}
                videoUrl={content.video_url}
                sourceFrameRate={frameRate}
                durationFrames={durationFrames}
                onFrameUpdate={setPlayheadFrame}
              />
            }
            chatHistory={
              <TimestampedEventLog<ChatMessage>
                log={content.chat_history}
                playheadFrame={playheadFrame}
                frameRate={frameRate}
                onSeekToFrame={handleSeekToFrame}
                renderEvent={(chat) => {
                  return (
                    <>
                      <span className="font-bold">{chat.username}</span>: {chat.message}
                    </>
                  );
                }}
                followPlayback={followPlayback}
              />
            }
            timeline={
              <SourceTimeline
                content={content}
                playheadFrame={playheadFrame}
                onSeekToFrame={handleSeekToFrame}
                onItemSelect={appendSectionToClips}
              />
            }
            transcript={
              <EditableTimestampedEventLog<TranscriptSegment>
                log={content.transcript}
                onChange={(updatedSegment) => {
                  // TODO
                  console.log(updatedSegment);
                }}
                onAdd={(newSegment) => {
                  // TODO
                  console.log(newSegment);
                }}
                onRemove={(segment) => {
                  // TODO
                  console.log(segment);
                }}
                playheadFrame={playheadFrame}
                frameRate={frameRate}
                onSeekToFrame={handleSeekToFrame}
                contentField="text"
                followPlayback={followPlayback}
              />
            }
            settings={
              <label className="mt-4 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={followPlayback}
                  onChange={(event) => setFollowPlayback(event.target.checked)}
                />
                Follow playback
              </label>
            }
          />

          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                if (unavailableCount === 0) onExport?.(selectedClips);
              }}
              disabled={unavailableCount > 0}
              variant="primary"
            >
              Export
            </Button>
            <Button
              onClick={() => {
                commitSelection(
                  findGaps(
                    {
                      durationFrames,
                      minGapFrames: secondsToFrame(SILENCE_CLIP_THRESHOLDS.gapSeconds, frameRate),
                      minSectionFrames: secondsToFrame(
                        SILENCE_CLIP_THRESHOLDS.sectionSeconds,
                        frameRate,
                      ),
                    },
                    content.silences,
                  ).map((range) => ({
                    id: `${sourceId}:${range.sourceInFrame}-${range.sourceOutFrame}`,
                    sourceId,
                    sourceFrameRate: frameRate,
                    sourceDurationFrames: durationFrames,
                    ...range,
                  })),
                );
              }}
            >
              Clip Silences
            </Button>
          </div>

          <div className="mt-6 mb-4 flex flex-wrap items-center gap-3">
            <Heading
              level={2}
              id="highlights"
              className="text-xl font-bold text-gray-800 dark:text-white"
            >
              Highlights
            </Heading>
            <Button
              className="mx-0! px-3! py-2! text-sm text-gray-800 dark:text-gray-100"
              variant="secondary"
              onClick={() => appendClips(highlightClips)}
              disabled={allHighlightsSelected}
            >
              Select all highlights
            </Button>
          </div>
          <TimeTable
            rows={content.highlights}
            onSeekToFrame={handleSeekToFrame}
            playheadFrame={playheadFrame}
            frameRate={frameRate}
            includeEnd
            includeReasoning
            canEdit
            canClip
            onClip={appendSectionToClips}
          />

          <Heading level={2} id="attentions">
            Attentions
          </Heading>
          <TimeTable
            rows={content.attentions}
            onSeekToFrame={handleSeekToFrame}
            playheadFrame={playheadFrame}
            frameRate={frameRate}
            includeEnd
            includeReasoning
          />

          <Heading level={2} id="transcription-errors">
            Transcription Errors
          </Heading>
          <TimeTable
            rows={content.transcription_errors}
            playheadFrame={playheadFrame}
            onSeekToFrame={handleSeekToFrame}
            frameRate={frameRate}
            includeCategory
          />
        </main>
        {selectedClips.length > 0 && (
          <div className="flex min-h-0 max-h-[50%] shrink-0 flex-col border-t border-gray-200 xl:max-h-none xl:w-[36rem] xl:border-t-0 xl:border-l dark:border-gray-700">
            <ClipSelectionDialog
              show
              clips={selectedClips}
              onExport={() => {
                if (unavailableCount === 0) onExport?.(selectedClips);
              }}
              exportDisabled={unavailableCount > 0}
              onClear={() => commitSelection([])}
              onReorder={commitSelection}
              onRemove={(id) => commitSelection(selectedClips.filter((clip) => clip.id !== id))}
              onCopyInPoint={handleCopyPoint("sourceInFrame")}
              onCopyOutPoint={handleCopyPoint("sourceOutFrame")}
              onSeekToFrame={handleSeekToFrame}
            />
          </div>
        )}
      </div>
    </div>
  );
}
