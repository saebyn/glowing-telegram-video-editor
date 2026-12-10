import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectProvider } from "@/context/ProjectContext";
import ProjectClipPreview from "./ProjectClipPreview";

afterEach(cleanup);

const props = {
  id: "example",
  title: "Example clip",
  durationFrames: 120,
  keyframeUrls: [],
  width: "136px",
  height: "76px",
};

it("shows identifying metadata immediately and replaces a failed still with a fallback", () => {
  const { container, rerender } = render(
    <ProjectProvider frameRate={{ numerator: 60, denominator: 1 }}>
      <ProjectClipPreview {...props} thumbnailUrl="/bad.png" />
    </ProjectProvider>,
  );

  expect(screen.getByRole("article", { name: "Example clip, 00:02" })).toBeVisible();
  expect(screen.getByText("Example clip", { exact: true })).toBeVisible();
  expect(screen.getByText("00:02", { exact: true })).toBeVisible();
  fireEvent.error(container.querySelector("img")!);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("No thumbnail")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Edit clip title" })).not.toBeInTheDocument();

  rerender(
    <ProjectProvider frameRate={{ numerator: 60, denominator: 1 }}>
      <ProjectClipPreview {...props} thumbnailUrl="/new.png" />
    </ProjectProvider>,
  );
  expect(container.querySelector("img")).toHaveAttribute("src", "/new.png");
});

it("preserves selection and title editing without requiring hover", () => {
  const onSelect = vi.fn();
  const onTitleUpdate = vi.fn();
  const prompt = vi.fn(() => "Renamed clip");
  vi.stubGlobal("prompt", prompt);
  try {
    render(
      <ProjectProvider frameRate={{ numerator: 60, denominator: 1 }}>
        <ProjectClipPreview
          {...props}
          showCheckbox
          onSelect={onSelect}
          onTitleUpdate={onTitleUpdate}
        />
      </ProjectProvider>,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Select clip" }));
    expect(onSelect).toHaveBeenCalledWith("example", true);
    fireEvent.click(screen.getByRole("button", { name: "Edit clip title" }));
    expect(onTitleUpdate).toHaveBeenCalledWith("example", "Renamed clip");
  } finally {
    vi.unstubAllGlobals();
  }
});
