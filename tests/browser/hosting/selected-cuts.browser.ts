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

async function expectCompleteRow(row: Locator, list: Locator) {
  await expectContained(row, list);
  await expect(row.getByRole("button")).toHaveCount(5);
  for (const button of await row.getByRole("button").all()) {
    await expectContained(button, row);
  }
}

for (const { story, count } of [
  { story: "default", count: 1 },
  { story: "multiple-cuts", count: 3 },
]) {
  test(`selected cuts ${story} shows every complete row without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto(`/iframe.html?id=molecules-selectedcutsdialog--${story}&viewMode=story`);

    const selection = page.getByRole("complementary", { name: "Selected Clips" });
    const list = selection.getByRole("list", { name: "Selected clip ranges" });
    const rows = list.getByRole("listitem");
    await expect(rows).toHaveCount(count);
    // Icon ligatures must finish loading before measuring row layout or overflow.
    await page.evaluate(() => document.fonts.ready);
    expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
    for (const row of await rows.all()) {
      await expectCompleteRow(row, list);
      const time = (await row.getByRole("link").first().boundingBox())!;
      const remove = (await row.getByTitle("Remove", { exact: true }).boundingBox())!;
      expect(Math.min(time.y + time.height, remove.y + remove.height)).toBeGreaterThan(
        Math.max(time.y, remove.y),
      );
    }
    expect(
      await list.evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeLessThanOrEqual(1);

    const heading = selection.getByRole("heading", { name: "Selected Clips" });
    const headingBounds = (await heading.boundingBox())!;
    for (const name of ["Clear", /Export$/]) {
      const button = selection.getByRole("button", { name, exact: true });
      await expectContained(button, selection);
      const bounds = (await button.boundingBox())!;
      expect(
        Math.min(headingBounds.y + headingBounds.height, bounds.y + bounds.height),
      ).toBeGreaterThan(Math.max(headingBounds.y, bounds.y));
    }
  });
}

test("many selected cuts scroll complete rows without moving the header", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/iframe.html?id=molecules-selectedcutsdialog--many-cuts&viewMode=story");

  const selection = page.getByRole("complementary", { name: "Selected Clips" });
  const list = selection.getByRole("list", { name: "Selected clip ranges" });
  const rows = list.getByRole("listitem");
  await expect(rows).toHaveCount(30);
  await page.evaluate(() => document.fonts.ready);
  await expectCompleteRow(rows.first(), list);
  expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  const heading = selection.getByRole("heading", { name: "Selected Clips" });
  const headerBefore = await heading.boundingBox();

  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expectCompleteRow(rows.last(), list);
  expect(await heading.boundingBox()).toEqual(headerBefore);
  await expectContained(selection.getByRole("button", { name: "Clear", exact: true }), selection);
  await expectContained(selection.getByRole("button", { name: /Export$/ }), selection);
});

test("a narrow selected-cuts pane keeps all row actions within its scroll area", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/iframe.html?id=molecules-selectedcutsdialog--narrow-pane&viewMode=story");

  const selection = page.getByRole("complementary", { name: "Selected Clips" });
  const list = selection.getByRole("list", { name: "Selected clip ranges" });
  const rows = list.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  await expectCompleteRow(rows.first(), list);
  expect(
    await list.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  const heading = selection.getByRole("heading", { name: "Selected Clips" });
  const headerBefore = await heading.boundingBox();

  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expectCompleteRow(rows.last(), list);
  expect(await heading.boundingBox()).toEqual(headerBefore);
  await expectContained(selection.getByRole("button", { name: "Clear", exact: true }), selection);
  await expectContained(selection.getByRole("button", { name: /Export$/ }), selection);
});
