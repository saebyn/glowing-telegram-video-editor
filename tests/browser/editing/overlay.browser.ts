import { expect, test } from "@playwright/test";
import { layeredEditStoryId, openWorkflow, recordEditorEmissions } from "../harness";

test("Fit to view includes a later overlay without extending the program", async ({ page }) => {
  await openWorkflow(page, layeredEditStoryId, {
    "sequence.tracks[2].kind": "overlay",
    "sequence.tracks[2].placements[0].sequenceStartFrame": 360,
  });
  const timeline = page.getByRole("region", { name: "Sequence timeline" });
  await expect(timeline.getByText("Duration: 00:04", { exact: true })).toBeVisible();
  await expect(timeline.getByRole("group").first()).toHaveAccessibleName("Track: Alternate");
  const overlay = timeline.getByRole("button", { name: "Lighthouse", exact: true }).first();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByRole("button", { name: "Fit to view", exact: true }).click();
  await timeline.scrollIntoViewIfNeeded();
  await expect(overlay).toBeInViewport({ ratio: 0.9 });
  await overlay.click();
  await expect(page.getByRole("region", { name: "Inspector" })).toContainText("360 inclusive");
});

test("moving a video onto the only overlay track changes its role and preserves its edits", async ({
  page,
}) => {
  const emissions = await recordEditorEmissions(page);
  await openWorkflow(page, layeredEditStoryId, {
    "sequence.tracks[0].placements[0].transitionOut.id": "reveal",
    "sequence.tracks[0].placements[0].transitionOut.kind": "fade",
    "sequence.tracks[0].placements[0].transitionOut.durationFrames": 12,
  });
  const timeline = page.getByRole("region", { name: "Sequence timeline" });
  const addOverlay = page.getByRole("button", { name: "Add overlay track" });
  await addOverlay.click();
  await expect(addOverlay).toHaveCount(0);
  await expect(timeline.getByRole("button", { name: "Reorder track: Overlay" })).toHaveCount(0);
  const opening = timeline.getByRole("button", { name: "Lighthouse", exact: true }).first();
  const fade = timeline.getByText("Fade out", { exact: true });
  await expect(fade).toBeVisible();
  const { sequences, cutListResults } = await emissions();
  const original = sequences[0];
  expect(original.tracks[0]).toMatchObject({ kind: "overlay", placements: [] });

  async function moveTo(label: string) {
    await opening.scrollIntoViewIfNeeded();
    const row = timeline.getByRole("group", { name: `Track: ${label}`, exact: true });
    const from = await opening.boundingBox();
    const to = await row.boundingBox();
    if (!from || !to) throw new Error("Missing placement or target row");
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
  }

  await moveTo("Overlay");
  await expect(fade).toHaveCount(0);
  const moved = await emissions();
  expect(moved.sequences[1].tracks[0].placements).toEqual(original.tracks[1].placements);
  expect(moved.cutListResults[1]).toMatchObject({
    ok: true,
    cutList: {
      inputMedia: [
        { sections: [{ startFrame: 114, endFrame: 354 }] },
        { sections: [{ startFrame: 501, endFrame: 561 }] },
      ],
      outputTrack: [{ mediaIndex: 0, sectionIndex: 0 }],
      overlayTracks: [{ mediaIndex: 1, sectionIndex: 0, startFrame: 0, type: "alpha" }],
    },
  });
  await opening.click();
  const inspector = page.getByRole("region", { name: "Inspector" });
  await expect(inspector).toContainText("Overlay · Picture only");
  await expect(inspector.getByRole("button", { name: /transition/i })).toHaveCount(0);
  await expect(inspector.getByRole("button", { name: "Trim placement" })).toBeVisible();
  await moveTo("Cutaways");
  await expect(fade).toBeVisible();
  const restored = await emissions();
  expect(restored.sequences[2]).toEqual(original);
  expect(restored.cutListResults[2]).toEqual(cutListResults[0]);
  await timeline.getByRole("button", { name: "Remove track: Overlay" }).click();
  await expect(addOverlay).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(addOverlay).toHaveCount(0);
});
