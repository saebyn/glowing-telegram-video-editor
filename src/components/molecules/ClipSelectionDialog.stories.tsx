import type { Meta, StoryObj } from "@storybook/react-vite";
import { action } from "storybook/actions";
import { sampleSource } from "@/fixtures/video";

import ClipSelectionDialog from "./ClipSelectionDialog";

// The sample cuts are 10 ms each, exactly one frame at 100 fps.
const clipSource = { ...sampleSource, sourceFrameRate: { numerator: 100, denominator: 1 } };
const clips = Array.from({ length: 30 }, (_, index) => ({
  ...clipSource,
  id: String(index + 1),
  sourceInFrame: index,
  sourceOutFrame: index + 1,
}));

const meta = {
  title: "Molecules/SelectedCutsDialog",
  component: ClipSelectionDialog,
  tags: ["molecules"],
  decorators: [
    (Story) => (
      <div className="flex h-[70vh] items-center justify-center">
        <div className="flex max-h-full w-full max-w-[42rem] flex-col">
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    show: true,
    onCopyInPoint: action("onCopyInPoint"),
    onCopyOutPoint: action("onCopyOutPoint"),
    onExport: action("onExport"),
    onClear: action("onClear"),
    onRemove: action("onRemove"),
    onReorder: action("onReorder"),
    onSeekToFrame: action("onSeekToFrame"),
  },
} satisfies Meta<typeof ClipSelectionDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { clips: clips.slice(0, 1) },
};

export const MultipleCuts: Story = {
  args: { clips: clips.slice(0, 3) },
};

export const ManyCuts: Story = {
  args: { clips },
};

export const NarrowPane: Story = {
  args: MultipleCuts.args,
  decorators: [
    (Story) => (
      <div className="flex h-144 max-h-full w-full max-w-96 flex-col self-center">
        <Story />
      </div>
    ),
  ],
};
