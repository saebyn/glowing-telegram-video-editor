import { expect, test } from "@playwright/test";
import { noEdits, openWorkflow, recordEditorEmissions, roughCutStoryId } from "../harness";

test("the page edits and restores history without either listener", async ({ page }) => {
  const emissions = await recordEditorEmissions(page);
  await openWorkflow(page, roughCutStoryId, {
    omitSequenceListener: "true",
    omitCutListListener: "true",
  });
  const timeline = page.getByRole("region", { name: "Sequence timeline" });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  const trim = page.getByRole("button", { name: "Trim placement", exact: true });
  const originalDuration = timeline.getByText("Duration: 00:06", { exact: true });
  const extendedDuration = timeline.getByText("Duration: 00:06.5", { exact: true });

  await timeline.getByRole("button", { name: "Harbor", exact: true }).last().click();
  await expect(trim).toBeEnabled();
  await page.getByLabel("Source out (exclusive frame)").fill("270");
  await trim.click();
  await expect(extendedDuration).toBeVisible();
  await undo.click();
  await expect(originalDuration).toBeVisible();
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect(extendedDuration).toBeVisible();
  expect(await emissions()).toStrictEqual(noEdits);
});

test("edits batched in one event notify in order and a late save cannot replace them", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=examples-sequence-editor-history--edit-while-saving&viewMode=story",
  );
  const timeline = page.getByRole("region", { name: "Sequence timeline" });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const notifications = page.getByLabel("Edit notifications");
  await expect(timeline).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Add two tracks" }).click();
  await expect(notifications).toHaveText(
    "sequence: 2 tracks → export: empty-sequence → sequence: 3 tracks → export: empty-sequence",
  );
  await page.getByRole("button", { name: "Receive first save response" }).click();
  await expect(timeline.getByText("Track 2", { exact: true })).toBeVisible();
  await undo.click();
  await expect(timeline.getByText("Track 2", { exact: true })).toHaveCount(0);
  await undo.click();
  await expect(timeline.getByText("Track 1", { exact: true })).toHaveCount(0);
  const beforeReopen = await notifications.textContent();
  await page.getByRole("button", { name: "Reopen saved snapshot" }).click();
  await expect(timeline.getByText("Track 1", { exact: true })).toBeVisible();
  await expect(undo).toBeDisabled();
  await expect(page.getByRole("button", { name: "Redo", exact: true })).toBeDisabled();
  expect(await notifications.textContent()).toBe(beforeReopen);
});

test("a listener-triggered edit notifies after both notifications for the triggering edit", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=examples-sequence-editor-history--notify-in-commit-order&viewMode=story",
  );
  await page.getByRole("button", { name: "Add track", exact: true }).click({ timeout: 20_000 });
  await expect(page.getByLabel("Edit notifications")).toHaveText(
    "track → empty-sequence → placement → CutList",
  );
});
