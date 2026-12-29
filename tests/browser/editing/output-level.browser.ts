import { expect, test } from "@playwright/test";
import { noEdits, openWorkflow, outputLevelStoryId, recordEditorEmissions } from "../harness";

test("audition, commit once, and undo output gain on one placement", async ({ page }) => {
  const emissions = await recordEditorEmissions(page);
  await openWorkflow(page, outputLevelStoryId);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const timeline = page.getByRole("region", { name: "Sequence timeline" });
  const lane = page.getByRole("group", { name: "Output level envelope" });
  await button("Output level").click();
  await expect(lane).toBeVisible();
  await expect(lane.getByRole("button")).toHaveCount(4);
  await timeline.getByRole("button", { name: "Lighthouse Audio and video", exact: true }).click();
  const slider = page.getByRole("slider", { name: "Output gain in dB" });
  await expect(slider).toHaveAttribute("aria-valuetext", "−6.0 dB");
  await button("Original").click();
  await expect(button("Original")).toHaveAttribute("aria-pressed", "true");
  await button("Corrected").click();
  expect(await emissions()).toEqual(noEdits);
  await slider.scrollIntoViewIfNeeded();
  const bounds = await slider.boundingBox();
  if (!bounds) throw new Error("Expected visible gain control");
  // Escape must discard the whole gesture, even if the pointer keeps moving.
  await page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.keyboard.press("Escape");
  await page.mouse.move(bounds.x + 2, bounds.y + bounds.height / 2, { steps: 3 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuetext", "−6.0 dB");
  expect(await emissions()).toEqual(noEdits);

  await page.mouse.move(bounds.x + bounds.width * 0.6, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 1, bounds.y + bounds.height / 2, { steps: 6 });
  await expect(slider).toHaveAttribute("aria-valuetext", "−60.0 dB");
  expect(await emissions()).toEqual(noEdits);
  await page.mouse.up();
  const { sequences, cutListResults } = await emissions();
  expect(sequences).toHaveLength(1);
  expect(cutListResults).toHaveLength(1);
  const placements = sequences[0].tracks[0].placements;
  expect(placements[0].outputLevel).toBeUndefined();
  expect(placements[2].outputLevel).toBeUndefined();
  expect(placements[1].outputLevel?.[1]).toMatchObject({ sourceFrameOffset: 0, volume: 0.001 });
  expect(cutListResults[0]).toMatchObject({
    ok: true,
    cutList: {
      audioMixing: [
        {
          sourceChannel: 0,
          outputChannel: 0,
          keyframes: [
            { frame: 220, volume: 1 },
            { frame: 240, volume: 0.001 },
            { frame: 479, volume: 0.001 },
            { frame: 499, volume: 1 },
          ],
        },
      ],
    },
  });
  await button("Undo").click();
  await expect(slider).toHaveAttribute("aria-valuetext", "−6.0 dB");
  await button("Redo").click();
  await button("Mute").click();
  await expect(slider).toHaveAttribute("aria-valuetext", "−∞ dB");
  await button("Unmute").click();
  await expect(slider).toHaveAttribute("aria-valuetext", "−60.0 dB");
  await button("Output level").click();
  await expect(lane).toHaveCount(0);
  expect((await emissions()).sequences).toHaveLength(5);
});

test("moving a cut point uses the grab offset even when Snap is on", async ({ page }) => {
  const emissions = await recordEditorEmissions(page);
  await openWorkflow(page, outputLevelStoryId);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Output level").click();
  await button("Snap").click();
  const lane = page.getByRole("group", { name: "Output level envelope" });
  const point = lane.locator('[data-level-frame="240"]');
  await point.scrollIntoViewIfNeeded();
  const box = await point.boundingBox();
  const plot = await lane.boundingBox();
  if (!box || !plot) throw new Error("Missing level point");
  const x = box.x + box.width / 2 + 4,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - (plot.width * 4) / 720, y, { steps: 3 });
  await page.mouse.up();
  await expect(lane.locator('[data-level-frame="236"]')).toBeVisible();
  await expect(lane.getByRole("button")).toHaveCount(4);
  const { sequences } = await emissions();
  expect(sequences).toHaveLength(1);
  expect(sequences[0].tracks[0].placements[1].outputLevel?.[1]).toMatchObject({
    sourceFrameOffset: -4,
  });
  await button("Undo").click();
  await expect(point).toBeVisible();
});
