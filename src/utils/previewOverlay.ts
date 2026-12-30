import type { WrappedCanvas } from "mediabunny";

// Match the render filter's normalized RGB distance from black (similarity
// 0.01, no blend). Keying replaces source alpha before the 0.8 multiplier.
export function applyBlackKey(rgba: Uint8ClampedArray) {
  const threshold = 3 * (255 * 0.01) ** 2;
  for (let i = 0; i < rgba.length; i += 4) {
    const distanceSquared = rgba[i] ** 2 + rgba[i + 1] ** 2 + rgba[i + 2] ** 2;
    rgba[i + 3] = distanceSquared <= threshold ? 0 : 255 * 0.8;
  }
}

// A still or repeated video frame may be shared with an ordinary placement.
// Cache the separate keyed picture only as long as that decoded frame lives.
const keyed = new WeakMap<WrappedCanvas["canvas"], HTMLCanvasElement>();

export function blackKeyOverlay(picture: WrappedCanvas["canvas"]) {
  const cached = keyed.get(picture);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Unable to prepare the overlay picture.");
  context.drawImage(picture, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  applyBlackKey(pixels.data);
  context.putImageData(pixels, 0, 0);
  keyed.set(picture, canvas);
  return canvas;
}
