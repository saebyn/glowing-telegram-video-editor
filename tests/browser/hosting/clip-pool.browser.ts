import { expect, test } from "@playwright/test";

for (const colorScheme of ["light", "dark"] as const) {
  test(`compact clip cards remain readable without hovering in ${colorScheme} mode`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme });
    await page.goto(
      "/iframe.html?id=organisms-sequenceclippool--narrow-mixed-thumbnails&viewMode=story",
    );

    const pool = page.getByRole("heading", { name: "Clip Pool" }).locator("..");
    const cards = pool.getByRole("article");
    await expect(cards).toHaveCount(3);
    for (const card of await cards.all()) {
      await expect(card).toBeVisible();
      const bounds = (await card.boundingBox())!;
      const poolBounds = (await pool.boundingBox())!;
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(poolBounds.x + poolBounds.width);
      const title = card.locator("span[title]");
      const duration = card.locator(".tabular-nums");
      await expect(title).toBeVisible();
      await expect(duration).toBeVisible();
      const titleBounds = (await title.boundingBox())!;
      const durationBounds = (await duration.boundingBox())!;
      expect(titleBounds.y + titleBounds.height).toBeLessThanOrEqual(durationBounds.y + 1);
      expect(durationBounds.y + durationBounds.height).toBeLessThanOrEqual(
        bounds.y + bounds.height,
      );
    }

    const harbor = cards.filter({ hasText: "Harbor" }).first();
    await expect(harbor.locator("img")).toHaveCount(1);
    await expect
      .poll(() => harbor.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
    const broken = cards.filter({ hasText: "A long lighthouse clip title" });
    await expect(broken.locator("img")).toHaveCount(0);
    await expect(broken.getByText("No thumbnail")).toBeVisible();
    const missing = cards.filter({ hasText: "Harbor ambience" });
    await expect(missing.locator("img")).toHaveCount(0);
    await expect(missing.getByText("No thumbnail")).toBeVisible();
  });
}

test("a long title does not cover keyboard-accessible title and selection controls", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=molecules-projectclippreview--long-title&viewMode=story");
  const card = page.getByRole("article", { name: /A very long clip title/ });
  await card.focus();
  await expect(card).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Edit clip title" })).toBeFocused();
  await page.keyboard.press("Tab");
  const checkbox = card.getByRole("checkbox", { name: "Select clip" });
  await expect(checkbox).toBeFocused();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
});
