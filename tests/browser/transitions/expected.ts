import { compiled } from "../harness";

// The editing stories start Harbor at 114 and end Lighthouse at 621.
// Assert both exported source ranges separately from the authored trims.
export function harborToLighthouse({
  harborEnd,
  lighthouseStart,
  duration,
}: {
  harborEnd: number;
  lighthouseStart: number;
  duration: number;
}) {
  return compiled({
    version: "1.0.0",
    inputMedia: [
      {
        s3Location: "s3://sequence-fixtures/harbor.mp4",
        sections: [{ startFrame: 114, endFrame: harborEnd }],
      },
      {
        s3Location: "s3://sequence-fixtures/lighthouse.mp4",
        sections: [{ startFrame: lighthouseStart, endFrame: 621 }],
      },
    ],
    outputTrack: [
      { mediaIndex: 0, sectionIndex: 0 },
      { mediaIndex: 1, sectionIndex: 0, transitionIn: { type: "fade", duration } },
    ],
  });
}
