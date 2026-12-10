import { useEffect, useMemo, useState } from "react";
import usePreloadImages from "@/hooks/usePreloadImages";
import { useProjectFrameRate } from "@/context/ProjectContext";
import { formatFrames } from "@/utils/frames";

const KEYFRAME_INTERVAL_MS = 200;

type ProjectClipPreviewProps = {
  /** Optional still image; an empty or failed URL also uses the fallback. */
  thumbnailUrl?: string;
  keyframeUrls: string[];
  title?: string;
  /** Clip length in project frames. */
  durationFrames: number;
  width: string;
  height: string;
  id: string;
  onTitleUpdate?: (id: string, newTitle: string) => void;
  /** @deprecated Clip metadata is now always visible. */
  forceShowOverlay?: boolean;
} & (
  | {
      showCheckbox: true;
      onSelect: (id: string, selected: boolean) => void;
    }
  | {
      showCheckbox?: false;
    }
);

function PreviewImage({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) return null;

  return (
    <img
      src={url}
      alt=""
      draggable={false}
      onError={() => setFailed(true)}
      className="pointer-events-none absolute inset-0 h-full w-full object-cover object-top"
    />
  );
}

function HoverKeyframe({ urls }: { urls: string[] }) {
  const [keyframe, setKeyframe] = useState(0);
  const count = urls.length;

  useEffect(() => {
    if (count <= 1) return;

    const interval = setInterval(() => {
      setKeyframe((prev) => (prev + 1) % count);
    }, KEYFRAME_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [count]);

  const url = urls[keyframe % count];
  return url ? <PreviewImage key={url} url={url} /> : null;
}

function ProjectClipPreview(props: ProjectClipPreviewProps) {
  const frameRate = useProjectFrameRate();
  const [hover, setHover] = useState(false);

  const keyframes = useMemo(
    () => props.keyframeUrls.filter((url) => url.trim() !== ""),
    [props.keyframeUrls],
  );
  usePreloadImages(keyframes);

  const title = props.title || `Clip ${props.id}`;
  const duration = formatFrames(props.durationFrames, frameRate);
  const thumbnail = props.thumbnailUrl?.trim() || keyframes[0];

  const handleClick = () => {
    if (!props.onTitleUpdate) return;

    const newTitle = prompt("Enter new title:", title);
    if (newTitle !== null && newTitle.trim() !== "") {
      props.onTitleUpdate(props.id, newTitle.trim());
    }
  };

  return (
    <div
      className="max-w-full"
      style={{ width: props.width, height: props.height }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {/* The card itself is a keyboard stop so its metadata can be inspected without a mouse. */}
      <article
        aria-label={`${title}, ${duration}`}
        tabIndex={0}
        className="relative h-full w-full overflow-hidden rounded-md border border-gray-300 bg-gray-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-gray-600 dark:bg-gray-700"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-1 flex justify-center text-xs text-gray-600 dark:text-gray-300"
        >
          <span className="pl-5">No thumbnail</span>
        </div>
        {thumbnail && <PreviewImage key={`still:${thumbnail}`} url={thumbnail} />}
        {hover && keyframes.length > 0 && (
          <HoverKeyframe key={`hover:${keyframes.join("\n")}`} urls={keyframes} />
        )}
        <div className="absolute top-1 left-1 cursor-move rounded-sm bg-black/75 p-0.5">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-4 w-4 text-white"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <title>Drag Handle</title>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 8h16M4 16h16"
            />
          </svg>
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-black/80 px-1.5 py-1 text-white">
          <div className="flex min-w-0 items-center gap-1">
            <span
              className="min-w-0 flex-1 line-clamp-2 text-xs leading-tight font-medium"
              title={title}
            >
              {title}
            </span>
            {props.onTitleUpdate && (
              <button
                type="button"
                onClick={handleClick}
                aria-label="Edit clip title"
                className="shrink-0 cursor-pointer rounded-sm border-0 bg-transparent p-1 focus-visible:outline-2"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-4 w-4 text-white"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <title>Edit Title</title>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                  />
                </svg>
              </button>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 text-xs tabular-nums">
            {props.showCheckbox && (
              <input
                type="checkbox"
                aria-label="Select clip"
                className="form-checkbox mr-auto h-4 w-4 text-blue-600"
                onChange={(event) => props.onSelect(props.id, event.target.checked)}
              />
            )}
            <span>{duration}</span>
          </div>
        </div>
      </article>
    </div>
  );
}

export default ProjectClipPreview;
