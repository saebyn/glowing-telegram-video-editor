import { useRef, useState } from "react";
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
import findGaps from "@/utils/findGaps";
import { secondsToFrame, snapFrame } from "@/utils/frames";

interface VideoSelectionPageProps {
  content: VideoMetadata;
  onExport?: (clips: VideoClip[]) => void;
}

const SILENCE_CLIP_THRESHOLDS = {
  gapSeconds: 30,
  sectionSeconds: 60,
};

export default function VideoSelectionPage(props: VideoSelectionPageProps) {
  return <SourceReview key={props.content.sourceId} {...props} />;
}

function SourceReview({ content, onExport }: VideoSelectionPageProps) {
  const [playheadFrame, setPlayheadFrame] = useState(0);
  const [followPlayback, setFollowPlayback] = useState(true);
  const videoPlayerRef = useRef<VideoPlayerRef>(null);
  const [selectedClips, setSelectedClips] = useState<VideoClip[]>([]);

  const { sourceId, frameRate, durationFrames } = content;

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
    setSelectedClips((previous) => {
      const selectedIds = new Set(previous.map((clip) => clip.id));
      const additions = clips.filter((clip) => {
        if (selectedIds.has(clip.id)) return false;
        selectedIds.add(clip.id);
        return true;
      });
      return additions.length > 0 ? [...previous, ...additions] : previous;
    });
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
      setSelectedClips((clips) =>
        clips.map((clip) => {
          if (clip.id === id) {
            const frame = snapFrame(playheadFrame, durationFrames);
            if (
              point === "sourceInFrame" ? frame < clip.sourceOutFrame : frame > clip.sourceInFrame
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
                onExport?.(selectedClips);
              }}
              variant="primary"
            >
              Export
            </Button>
            <Button
              onClick={() => {
                setSelectedClips(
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
              onExport={() => onExport?.(selectedClips)}
              onClear={() => setSelectedClips([])}
              onReorder={setSelectedClips}
              onRemove={(id) => setSelectedClips((clips) => clips.filter((clip) => clip.id !== id))}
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
