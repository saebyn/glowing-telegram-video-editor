import { expect, test } from "@playwright/test";

test("a transparent video reveals the same underlying picture when seeking in either direction", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=examples-overlay-track--animated-iris&viewMode=story");
  const picture = page.getByRole("img", { name: "Sequence picture" });
  const playhead = page.getByRole("slider", { name: "Sequence playhead" });
  const sample = () =>
    picture.evaluate((el) => {
      const context = (el as HTMLCanvasElement).getContext("2d")!;
      // The sun is inside the opening. The left sky is behind the moving border.
      return [
        context.getImageData(348, 90, 1, 1).data[0],
        context.getImageData(85, 70, 1, 1).data[0],
      ];
    });
  await expect.poll(async () => (await sample())[0], { timeout: 20_000 }).toBeGreaterThan(245);
  expect((await sample())[1]).toBeLessThan(35);
  for (let n = 0; n < 24; n++) await playhead.press("ArrowRight");
  await expect(page.getByText("Paused · Sequence frame 24 of 540")).toBeVisible();
  await expect.poll(async () => (await sample())[1]).toBeGreaterThan(130);
  for (let n = 24; n < 30; n++) await playhead.press("ArrowRight");
  await expect(page.getByText("Paused · Sequence frame 30 of 540")).toBeVisible();
  await expect.poll(async () => (await sample())[1]).toBeGreaterThan(130);
  await playhead.press("Home");
  await expect.poll(async () => (await sample())[1]).toBeLessThan(35);
  expect((await sample())[0]).toBeGreaterThan(245);
});
