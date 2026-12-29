import { afterEach, expect, it, vi } from "vitest";
import { createPreviewSound, type PreviewSoundBlock } from "./previewSound";

function gainNode() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    },
  };
}

function block(weight: number, endWeight: number): PreviewSoundBlock {
  return {
    sourceId: "tone",
    time: 0,
    weight,
    endWeight,
    buffers: [{ timestamp: 0, buffer: { duration: 1 } as AudioBuffer }],
  };
}

afterEach(() => vi.unstubAllGlobals());

it("ramps the post-mix gain independently of transition weights, bypasses and clears queued gain on seek", async () => {
  const destination = {};
  const nodes: ReturnType<typeof gainNode>[] = [];
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      currentTime = 1;
      destination = destination;
      createGain() {
        const node = gainNode();
        nodes.push(node);
        return node;
      }
      createBufferSource() {
        return { connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      }
    },
  );
  const sound = createPreviewSound();
  sound.setOutputLevel([
    { frame: 10, volume: 1 },
    { frame: 12, volume: 0 },
  ]);
  await sound.unlock();
  sound.play(11, 0, 0.125, [block(1, 0), block(0, 1)]);
  const [output, outgoing, incoming] = nodes;
  expect(outgoing.connect).toHaveBeenCalledWith(output);
  expect(incoming.connect).toHaveBeenCalledWith(output);
  expect(output.connect).toHaveBeenCalledWith(destination);
  expect(outgoing.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 1.125);
  expect(incoming.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, 1.125);
  expect(output.gain.setValueAtTime).toHaveBeenCalledWith(0.5, 1);
  expect(output.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 1.125);

  sound.setOutputLevel([]);
  sound.play(12, 0, 0.125, [block(1, 1)]);
  expect(output.gain.setValueAtTime).toHaveBeenLastCalledWith(1, 1.125);
  expect(output.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, 1.25);

  sound.stop();
  expect(output.gain.cancelScheduledValues).toHaveBeenCalledWith(0);
  sound.setOutputLevel([
    { frame: 0, volume: 0 },
    { frame: 1, volume: 1 },
  ]);
  sound.play(0, -0.0625, 0.125, [block(1, 1)]);
  expect(output.gain.setValueAtTime).toHaveBeenLastCalledWith(0.5, 1);
  expect(output.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, 1.0625);
});
