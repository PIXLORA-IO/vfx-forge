import { addOutline } from 'pixel-snap';
import type { PixelGrid, RGBA } from '../types';

/** Mirrors a pixel grid horizontally (left to right), returning a new grid. */
export function flipHorizontal(image: PixelGrid): PixelGrid {
  const { width, height, data } = image;
  const output = new Uint8ClampedArray(data.length);
  const rowBytes = width * 4;
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowBytes;
    for (let x = 0; x < width; x += 1) {
      const source = rowStart + x * 4;
      const target = rowStart + (width - 1 - x) * 4;
      output[target] = data[source] as number;
      output[target + 1] = data[source + 1] as number;
      output[target + 2] = data[source + 2] as number;
      output[target + 3] = data[source + 3] as number;
    }
  }
  return { width, height, data: output };
}

/** Mirrors a pixel grid vertically (top to bottom), returning a new grid. */
export function flipVertical(image: PixelGrid): PixelGrid {
  const { width, height, data } = image;
  const output = new Uint8ClampedArray(data.length);
  const rowBytes = width * 4;
  for (let y = 0; y < height; y += 1) {
    const targetRow = (height - 1 - y) * rowBytes;
    output.set(data.subarray(y * rowBytes, (y + 1) * rowBytes), targetRow);
  }
  return { width, height, data: output };
}

export interface PostProcessOptions {
  outline: RGBA | null;
  flipX: boolean;
  flipY: boolean;
}

/**
 * Applies render-stage post-processing to raw frames, in order: a 1px
 * 4-connected outline (before palette locking, so the outline color is
 * quantized with the rest of the frame), then horizontal and vertical
 * mirroring. Returns the input frames untouched when no option is set, and
 * never mutates a frame.
 */
export function postProcessFrames(frames: PixelGrid[], options: PostProcessOptions): PixelGrid[] {
  const { outline, flipX, flipY } = options;
  if (outline === null && !flipX && !flipY) return frames;
  return frames.map((frame) => {
    let result = outline === null ? frame : addOutline(frame, outline, 4, false);
    if (flipX) result = flipHorizontal(result);
    if (flipY) result = flipVertical(result);
    return result;
  });
}
