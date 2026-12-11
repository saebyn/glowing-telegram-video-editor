import { expect, test, type Locator } from "@playwright/test";

async function expectContained(element: Locator, container: Locator) {
  await expect(element).toBeInViewport({ ratio: 1 });
  const elementBounds = (await element.boundingBox())!;
  const containerBounds = (await container.boundingBox())!;
  expect(elementBounds.x).toBeGreaterThanOrEqual(containerBounds.x - 1);
  expect(elementBounds.y).toBeGreaterThanOrEqual(containerBounds.y - 1);
  expect(elementBounds.x + elementBounds.width).toBeLessThanOrEqual(
    containerBounds.x + containerBounds.width + 1,
  );
  expect(elementBounds.y + elementBounds.height).toBeLessThanOrEqual(
    containerBounds.y + containerBounds.height + 1,
  );
}

test("bulk highlight selection sits beside its section heading", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/iframe.html?id=pages-videoselectionpage--dense-chat&viewMode=story");

  const main = page.getByRole("main");
  const heading = main.getByRole("heading", { name: "Highlights", exact: true });
  const selectAll = main.getByRole("button", { name: "Select all highlights" });
  await selectAll.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  await expectContained(heading, main);
  await expectContained(selectAll, main);
  const headingBounds = (await heading.boundingBox())!;
  const buttonBounds = (await selectAll.boundingBox())!;
  const gap = buttonBounds.x - (headingBounds.x + headingBounds.width);
  expect(gap).toBeGreaterThanOrEqual(4);
  expect(gap).toBeLessThanOrEqual(24);
  expect(
    Math.min(headingBounds.y + headingBounds.height, buttonBounds.y + buttonBounds.height),
  ).toBeGreaterThan(Math.max(headingBounds.y, buttonBounds.y));

  for (const name of ["Export", "Clip Silences"]) {
    const toolbarButton = (await main.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(Math.min(headingBounds.y, buttonBounds.y)).toBeGreaterThanOrEqual(
      toolbarButton.y + toolbarButton.height + 8,
    );
  }
});

for (const { width, height, colorScheme } of [
  { width: 1440, height: 900, colorScheme: "light" as const },
  { width: 900, height: 700, colorScheme: "dark" as const },
  { width: 390, height: 844, colorScheme: "light" as const },
]) {
  test(`source review keeps a large selection separate from clip actions at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await page.goto("/iframe.html?id=pages-videoselectionpage--embedded-review&viewMode=story");

    const selectAll = page.getByRole("button", { name: "Select all highlights" });
    await selectAll.waitFor({ state: "visible", timeout: 20_000 });
    await selectAll.click();
    await expect(selectAll).toBeDisabled();

    const selection = page.getByRole("complementary", { name: "Selected Clips" });
    const list = selection.getByRole("list", { name: "Selected clip ranges" });
    await expect(list.getByRole("listitem")).toHaveCount(30);
    // Selected clip icon ligatures can affect overflow while their font loads.
    await page.evaluate(() => document.fonts.ready);
    await expectContained(list.getByRole("listitem").first(), list);
    const reviewBounds = (await page.getByRole("main").boundingBox())!;
    const selectionBounds = (await selection.boundingBox())!;
    expect(selectionBounds.y).toBeGreaterThanOrEqual(0);
    expect(selectionBounds.y + selectionBounds.height).toBeLessThanOrEqual(height);
    if (width >= 1280) {
      expect(reviewBounds.x + reviewBounds.width).toBeLessThanOrEqual(selectionBounds.x);
    } else {
      expect(reviewBounds.y + reviewBounds.height).toBeLessThanOrEqual(selectionBounds.y);
    }
    expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );

    const header = selection.getByRole("heading", { name: "Selected Clips" });
    const headerBeforeScroll = (await header.boundingBox())!;
    await list.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const lastRow = list.getByRole("listitem").last();
    await expectContained(lastRow, list);
    for (const button of await lastRow.getByRole("button").all()) {
      await expectContained(button, lastRow);
    }
    expect(await header.boundingBox()).toEqual(headerBeforeScroll);
    await lastRow.getByTitle("Remove", { exact: true }).click();
    await expect(list.getByRole("listitem")).toHaveCount(29);
    // A changed duration can widen the summary without moving the header.
    const headerAfterRemoval = (await header.boundingBox())!;
    expect({ x: headerAfterRemoval.x, y: headerAfterRemoval.y }).toEqual({
      x: headerBeforeScroll.x,
      y: headerBeforeScroll.y,
    });
    await expectContained(selection.getByRole("button", { name: "Clear", exact: true }), selection);
    await expectContained(selection.getByRole("button", { name: /Export/ }), selection);

    // Opening the selection pane narrows the video column. Its playback controls
    // must wrap within that column instead of extending beneath Chat.
    const playbackBar = page
      .getByRole("main")
      .getByRole("button", { name: "Fullscreen", exact: true })
      .locator("..");
    const playerColumn = playbackBar.locator("..");
    const playbackControls = [
      ...(await playbackBar.getByRole("button").all()),
      playbackBar.getByRole("combobox"),
    ];
    for (const control of playbackControls) {
      await control.evaluate((element) =>
        element.scrollIntoView({ block: "center", inline: "nearest" }),
      );
      await expectContained(control, playbackBar);
      await expectContained(control, playerColumn);
    }

    // Reach the last table action with a full selection pane still open.
    await page
      .getByRole("row", { name: /Highlight 30/ })
      .getByRole("button", { name: "Clip", exact: true })
      .click();
    await expect(list.getByRole("listitem")).toHaveCount(30);
    await expect(selectAll).toBeDisabled();
  });
}

test("a host can reopen an edited selection and retry export without losing the draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    "/iframe.html?id=pages-videoselectionpage--host-managed-selection&viewMode=story",
  );
  await page.getByRole("button", { name: "Select all highlights" }).click();
  const selection = page.getByRole("complementary", { name: "Selected Clips" });
  const rows = selection.getByRole("listitem");
  await expect(rows).toHaveCount(3);

  // Extend the first clip to the second clip's out point, then move it below the second.
  await rows.nth(1).getByRole("link").last().click();
  await rows.nth(0).getByTitle("Copy out point from playhead").click();
  await rows.nth(0).getByTitle("Move down").click();

  const saved = page.locator('pre[aria-label="Saved selection snapshot"]');
  const exported = page.locator('pre[aria-label="Exported selection snapshot"]');
  await expect
    .poll(async () => JSON.parse((await saved.textContent())!))
    .toEqual([
      expect.objectContaining({ id: "many-highlights:section:4-8", sourceOutFrame: 8 }),
      expect.objectContaining({
        id: "many-highlights:section:0-4",
        sourceInFrame: 0,
        sourceOutFrame: 8,
      }),
      expect.objectContaining({ id: "many-highlights:section:8-12", sourceOutFrame: 12 }),
    ]);
  const draft = (await saved.textContent())!;

  await page.getByRole("button", { name: "Close review" }).click();
  await expect(selection).toHaveCount(0);
  await page.getByRole("button", { name: "Open review" }).click();
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Select all highlights" })).toBeDisabled();
  await selection.getByRole("button", { name: /Export/ }).click();
  await expect(exported).toHaveText(draft);
  await expect(saved).toHaveText(draft);
  await expect(rows).toHaveCount(3);

  await page.getByRole("button", { name: "Reopen saved selection" }).click();
  await expect(rows).toHaveCount(3);
  await selection.getByRole("button", { name: /Export/ }).click();
  await expect(exported).toHaveText(draft);
  await page.getByRole("button", { name: "Discard draft" }).click();
  await expect(selection).toHaveCount(0);
  await expect(saved).toHaveText("[]");
});
