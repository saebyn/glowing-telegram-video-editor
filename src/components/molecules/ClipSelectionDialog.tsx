import Button from "@/components/atoms/Button";
import IconButton from "@/components/atoms/IconButton";

import TimeLink from "@/components/atoms/TimeLink";
import type { VideoClip } from "@/types";
import { formatSeconds } from "@/utils/duration";
import { framesToSeconds } from "@/utils/frames";
import DEFAULT_KEYFRAME_SRC from "../../assets/logo.svg";

interface Props {
  clips: VideoClip[];
  show: boolean;
  onClear: () => void;
  onExport: () => void;
  exportDisabled?: boolean;
  onRemove: (id: string) => void;
  onReorder: (clips: VideoClip[]) => void;
  onCopyInPoint: (id: string) => void;
  onCopyOutPoint: (id: string) => void;
  onSeekToFrame: (sourceFrame: number) => void;
}

export default function ClipSelectionDialog({
  clips,
  show,
  onClear,
  onExport,
  exportDisabled,
  onRemove,
  onReorder,
  onCopyInPoint,
  onCopyOutPoint,
  onSeekToFrame,
}: Props) {
  if (!show) {
    return null;
  }

  const totalSeconds = clips.reduce((total, clip) => {
    const { sourceInFrame, sourceOutFrame, sourceFrameRate } = clip;
    return Number.isSafeInteger(sourceInFrame) &&
      Number.isSafeInteger(sourceOutFrame) &&
      sourceInFrame >= 0 &&
      sourceOutFrame > sourceInFrame
      ? total + framesToSeconds(sourceOutFrame - sourceInFrame, sourceFrameRate)
      : total;
  }, 0);

  const handleRemove = (id: string) => {
    onRemove(id);
  };

  const handleReorder = (index: number, direction: "up" | "down") => {
    const newClips = [...clips];
    const [removed] = newClips.splice(index, 1);
    newClips.splice(direction === "up" ? index - 1 : index + 1, 0, removed);
    onReorder(newClips);
  };

  return (
    <aside
      aria-label="Selected Clips"
      className="flex min-h-0 max-h-full w-full flex-auto flex-col gap-4 overflow-hidden bg-white p-4 text-gray-800 shadow-lg dark:bg-gray-800 dark:text-white"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Selected Clips</h2>
          <output className="block font-semibold tabular-nums">
            Total duration: {formatSeconds(totalSeconds)}
          </output>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button className="mx-0!" variant="danger" onClick={onClear}>
            Clear
          </Button>
          <IconButton
            className="mx-0!"
            variant="primary"
            onClick={onExport}
            disabled={exportDisabled}
            icon="file_export"
            text="Export"
          />
        </div>
      </div>
      <ul aria-label="Selected clip ranges" className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {clips.map((clip, index) => (
          <li
            key={clip.id}
            className="animate-highlight-new flex flex-wrap items-center justify-between gap-2 rounded-sm border border-gray-200 p-1 dark:border-gray-700"
          >
            <div className="flex min-w-0 items-center gap-2">
              <img
                src={clip.keyframeSrc || DEFAULT_KEYFRAME_SRC}
                width={48}
                height={45}
                alt={`Keyframe for clip ${clip.id}`}
                className="shrink-0"
              />
              <div className="whitespace-nowrap tabular-nums">
                <TimeLink
                  onClick={onSeekToFrame}
                  frame={clip.sourceInFrame}
                  frameRate={clip.sourceFrameRate}
                />
                -{" "}
                <TimeLink
                  onClick={onSeekToFrame}
                  frame={clip.sourceOutFrame}
                  frameRate={clip.sourceFrameRate}
                />
              </div>
            </div>
            <div className="flex max-w-full flex-wrap gap-1">
              <IconButton
                className="mx-0! px-2! py-1!"
                onClick={() => handleRemove(clip.id)}
                icon="close"
                title="Remove"
                variant="danger"
              />
              <IconButton
                className="mx-0! px-2! py-1!"
                onClick={() => handleReorder(index, "up")}
                disabled={index === 0}
                icon="move_up"
                title="Move up"
              />
              <IconButton
                className="mx-0! px-2! py-1!"
                onClick={() => handleReorder(index, "down")}
                disabled={index === clips.length - 1}
                icon="move_down"
                title="Move down"
              />
              <IconButton
                className="mx-0! px-2! py-1!"
                onClick={() => onCopyInPoint(clip.id)}
                icon="line_start_square"
                title="Copy in point from playhead"
                variant="secondary"
              />
              <IconButton
                className="mx-0! px-2! py-1!"
                onClick={() => onCopyOutPoint(clip.id)}
                icon="line_end_square"
                title="Copy out point from playhead"
                variant="secondary"
              />
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}
