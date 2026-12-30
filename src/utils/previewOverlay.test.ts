import { expect, test } from "vitest";
import { applyBlackKey } from "./previewOverlay";

test("the black key removes near-black and sets other pixels to 80 percent opacity", () => {
  const pixels = new Uint8ClampedArray([0, 0, 0, 255, 2, 2, 2, 255, 3, 3, 3, 255, 70, 80, 90, 150]);
  applyBlackKey(pixels);
  expect([...pixels]).toEqual([0, 0, 0, 0, 2, 2, 2, 0, 3, 3, 3, 204, 70, 80, 90, 204]);
});
