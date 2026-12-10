import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import harborThumbnail from "@/fixtures/sequence-harbor.svg?no-inline";
import lighthouseThumbnail from "@/fixtures/sequence-lighthouse.svg?no-inline";
import { withSampleProject } from "@/fixtures/video";
import ProjectClipPreview from "./ProjectClipPreview";

const meta = {
  title: "Molecules/ProjectClipPreview",
  component: ProjectClipPreview,
  tags: ["molecules"],
  decorators: [withSampleProject],

  argTypes: {
    onSelect: { action: "onSelect" },
    onTitleUpdate: { action: "onTitleUpdate" },
  },
} satisfies Meta<typeof ProjectClipPreview>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default = {
  args: {
    thumbnailUrl: harborThumbnail,
    keyframeUrls: [harborThumbnail, lighthouseThumbnail],
    title: "Sample Project Clip",
    durationFrames: 7200,
    width: "150px",
    height: "115px",
    id: "clip-1",
    showCheckbox: false,
  },
} satisfies Story;

export const MissingThumbnail = {
  args: {
    ...Default.args,
    thumbnailUrl: undefined,
    keyframeUrls: [],
    width: "136px",
    height: "76px",
  },
} satisfies Story;

export const BrokenThumbnail = {
  args: { ...MissingThumbnail.args, thumbnailUrl: "/missing-thumbnail.png" },
} satisfies Story;

export const LongTitle = {
  args: {
    ...MissingThumbnail.args,
    title: "A very long clip title describing an important moment from the source",
    showCheckbox: true,
    onSelect: fn(),
    onTitleUpdate: fn(),
  },
} satisfies Story;
