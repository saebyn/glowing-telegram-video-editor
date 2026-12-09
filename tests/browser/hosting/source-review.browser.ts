import { expect, test } from "@playwright/test";

for (const { width, height, colorScheme } of [
  { width: 1440, height: 900, colorScheme: "light" as const },
  { width: 900, height: 700, colorScheme: "dark" as const },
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
    const headerBeforeScroll = await header.boundingBox();
    await list.getByRole("listitem").last().getByTitle("Remove", { exact: true }).click();
    await expect(list.getByRole("listitem")).toHaveCount(29);
    expect(await header.boundingBox()).toEqual(headerBeforeScroll);
    await expect(selection.getByRole("button", { name: "Clear", exact: true })).toBeVisible();
    await expect(selection.getByRole("button", { name: /Export/ })).toBeVisible();

    // Reach the last table action with a full selection pane still open.
    await page
      .getByRole("row", { name: /Highlight 30/ })
      .getByRole("button", { name: "Clip", exact: true })
      .click();
    await expect(list.getByRole("listitem")).toHaveCount(30);
    await expect(selectAll).toBeDisabled();
  });
}
