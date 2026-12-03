import { expect, test, type Page } from "@playwright/test";
import {
  layeredEditStoryId,
  noEdits,
  openWorkflow,
  recordEditorEmissions,
  roughCutDepartureAt,
  roughCutStoryId,
} from "../harness";

async function recordInputErrors(page: Page) {
  await page.addInitScript(() => {
    const errors: unknown[] = [];
    Object.assign(window, { sequenceEditorInputErrors: errors });
    window.addEventListener("sequence-editor:input-error", (event) => {
      errors.push((event as CustomEvent).detail);
    });
  });
  return () =>
    page.evaluate(
      () =>
        (window as Window & { sequenceEditorInputErrors?: unknown[] }).sequenceEditorInputErrors,
    );
}

test("a loaded edit lists its gaps and can seek to the first without proposing an edit", async ({
  page,
}) => {
  const emissions = await recordEditorEmissions(page);
  const inputErrors = await recordInputErrors(page);
  await openWorkflow(page, roughCutStoryId, roughCutDepartureAt(420).args);
  const gaps = page.getByRole("region", { name: "CutList issues" });
  await expect(gaps).toContainText("Gaps are valid in a sequence");
  await expect(gaps).toContainText("120 inclusive – 240 exclusive");
  await expect(gaps).toContainText("360 inclusive – 420 exclusive");

  await gaps.getByRole("button", { name: "Jump to first gap" }).press("Enter");
  await expect(page.getByLabel("Sequence playhead position")).toHaveText("Sequence frame 120");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  expect(await emissions()).toEqual(noEdits);
  expect(await inputErrors()).toEqual([]);
});

test("a missing source can point to its placement even on a locked track", async ({ page }) => {
  const emissions = await recordEditorEmissions(page);
  const query = new URLSearchParams({
    id: layeredEditStoryId,
    viewMode: "story",
    args: "sources.harbor-recording:!undefined;initialSequence.tracks[1].locked:true",
  });
  await page.goto(`/iframe.html?${query}`);
  const issues = page.getByRole("region", { name: "CutList issues" });
  await expect(issues).toContainText("Missing source metadata for harbor-recording", {
    timeout: 20_000,
  });
  await issues.getByRole("button", { name: "Inspect Harbor on Main" }).press("Space");
  await expect(
    page.getByText("This track is locked. Its placements can be inspected"),
  ).toBeVisible();
  await expect(page.getByText("Source in/out (source frames): 114 inclusive")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  expect(await emissions()).toEqual(noEdits);
});

test("an unresolved clip is explained without inferring a gap or offering inspection", async ({
  page,
}) => {
  const emissions = await recordEditorEmissions(page);
  const inputErrors = await recordInputErrors(page);
  await openWorkflow(page, roughCutStoryId, {
    "sequence.tracks[0].placements[0].clipId": "unmapped",
  });
  const issues = page.getByRole("region", { name: "CutList issues" });
  await expect(issues).toContainText("Missing clip metadata for unmapped");
  await expect(issues.getByRole("button")).toHaveCount(0);
  await expect
    .poll(inputErrors)
    .toEqual([[{ code: "missing-clip", placementId: "harbor-open", clipId: "unmapped" }]]);
  expect(await emissions()).toEqual(noEdits);
});

test("a source rate mismatch is identified separately and opens the hidden Inspector", async ({
  page,
}) => {
  const emissions = await recordEditorEmissions(page);
  const query = new URLSearchParams({
    id: layeredEditStoryId,
    viewMode: "story",
    args: "clips[0].sourceFrameRate.numerator:30",
  });
  await page.goto(`/iframe.html?${query}`);
  const editor = page.getByRole("region", { name: "Sequence editor", exact: true });
  const inspectorToggle = editor.getByRole("button", { name: "Inspector", exact: true });
  await inspectorToggle.click({ timeout: 20_000 });
  const issues = editor.getByRole("region", { name: "CutList issues" });
  await expect(issues).toContainText(
    "Source frame rate 30/1 does not match project frame rate 60/1",
  );
  await issues.getByRole("button", { name: "Inspect Harbor on Main" }).press("Enter");
  await expect(inspectorToggle).toHaveAttribute("aria-pressed", "true");
  await expect(editor.getByText("Source in/out (source frames): 114 inclusive")).toBeVisible();
  expect(await emissions()).toEqual(noEdits);
});

test("a host-built layout stops playback and rejects retained actions until inputs recover", async ({
  page,
}) => {
  const emissions = await recordEditorEmissions(page);
  const inputErrors = await recordInputErrors(page);
  await page.goto(
    "/iframe.html?id=examples-sequence-editor-composition--replace-invalid-inputs&viewMode=story",
  );
  await page.getByRole("button", { name: "Retain slot actions" }).click({ timeout: 20_000 });
  const replace = page.getByRole("button", { name: "Replace host inputs" });
  const preview = page.getByText(/Sequence frame \d+ of \d+ ·/);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(preview).toContainText("forward");
  await replace.click();
  const invalidRate = page.getByText("The project frame rate must be a positive ratio");
  await expect(invalidRate).toBeVisible();
  await expect(preview).toContainText("paused");
  await expect(preview).toContainText("of 0 ·");
  const frame = await page.getByLabel("Preview sequence frame").innerText();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Invoke retained edit and transport" }).click();
  await expect(preview).toContainText("paused");
  await expect(page.getByLabel("Preview sequence frame")).toHaveText(frame);
  expect(await emissions()).toEqual(noEdits);

  const fractional = {
    code: "invalid-project-frame-rate",
    frameRate: { numerator: 29.97, denominator: 1 },
  };
  const zero = { ...fractional, frameRate: { numerator: 0, denominator: 1 } };
  await expect.poll(inputErrors).toEqual([[fractional]]);
  await replace.click(); // Equivalent diagnostic with new inputs and reversed rate key order.
  await expect(page.getByText("Host input replacement 2")).toBeVisible();
  expect(await inputErrors()).toEqual([[fractional]]);
  await replace.click();
  await expect.poll(inputErrors).toEqual([[fractional], [zero]]);
  await replace.click();
  await expect(invalidRate).toHaveCount(0);
  expect(await emissions()).toEqual(noEdits);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(preview).toContainText("forward");
  await replace.click();
  await expect.poll(inputErrors).toEqual([[fractional], [zero], [fractional]]);
  await expect(preview).toContainText("paused");
});
