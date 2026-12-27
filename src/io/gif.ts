import { medianCut } from 'pixel-snap';
import type { PixelGrid } from '../types';

const DEFAULT_GIF_FPS = 12;
const DEFAULT_GIF_LOOP = 0;
const DEFAULT_GIF_ALPHA_THRESHOLD = 128;
const MAX_GIF_DIMENSION = 65535;
const MAX_GIF_UINT16 = 0xffff;
const MAX_LZW_CODES = 4096;
/** Unique opaque colors to collect before falling back to quantization. */
const COLOR_COLLECT_LIMIT = 257;

export interface GifEncodeOptions {
  /** Playback rate; GIF delays have centisecond precision (default 12). */
  fps?: number;
  /** Loop count; 0 loops forever. Only written for animated GIFs (default 0). */
  loop?: number;
  /** Alpha cutoff 0-255; pixels below it become transparent (default 128). */
  alphaThreshold?: number;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

class ByteWriter {
  private readonly bytes: number[] = [];

  byte(value: number): void {
    this.bytes.push(value & 0xff);
  }

  ascii(text: string): void {
    for (let index = 0; index < text.length; index += 1) {
      this.bytes.push(text.charCodeAt(index) & 0x7f);
    }
  }

  /** Writes a little-endian unsigned 16-bit integer. */
  uint16(value: number): void {
    this.bytes.push(value & 0xff, (value >>> 8) & 0xff);
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

/**
 * GIF-flavored variable-width LZW compression.
 *
 * Code-size growth follows the decoder's table-full boundary: the encoder's
 * dictionary is always one entry ahead of the decoder's, so the code width is
 * bumped right after emitting a code once `nextCode` passes the current width.
 */
function lzwCompress(indices: Uint8Array, minCodeSize: number): number[] {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const output: number[] = [];
  const dictionary = new Map<number, number>();
  let codeSize = minCodeSize + 1;
  let maxCode = (1 << codeSize) - 1;
  let nextCode = clearCode + 2;
  let bitBuffer = 0;
  let bitCount = 0;

  const emit = (code: number): void => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      output.push(bitBuffer & 0xff);
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
    if (nextCode > maxCode && codeSize < 12) {
      codeSize += 1;
      maxCode = (1 << codeSize) - 1;
    }
  };

  emit(clearCode);
  let prefix = indices[0] as number;
  for (let index = 1; index < indices.length; index += 1) {
    const symbol = indices[index] as number;
    const key = (prefix << 8) | symbol;
    const existing = dictionary.get(key);
    if (existing !== undefined) {
      prefix = existing;
      continue;
    }
    emit(prefix);
    if (nextCode < MAX_LZW_CODES) {
      dictionary.set(key, nextCode);
      nextCode += 1;
    } else {
      // The table is full: flush a clear code, then restart the dictionary.
      emit(clearCode);
      dictionary.clear();
      nextCode = clearCode + 2;
      codeSize = minCodeSize + 1;
      maxCode = (1 << codeSize) - 1;
    }
    prefix = symbol;
  }
  emit(prefix);
  emit(endCode);
  if (bitCount > 0) output.push(bitBuffer & 0xff);
  return output;
}

/** Writes LZW output as length-prefixed sub-blocks (max 255 bytes each). */
function writeSubBlocks(writer: ByteWriter, data: readonly number[]): void {
  for (let offset = 0; offset < data.length; offset += 255) {
    const end = Math.min(offset + 255, data.length);
    writer.byte(end - offset);
    for (let index = offset; index < end; index += 1) {
      writer.byte(data[index] as number);
    }
  }
  writer.byte(0);
}

/**
 * Builds one shared Median-Cut palette across every frame. Pixels below the
 * alpha threshold are zeroed in the stacked copy so they never influence the
 * palette (medianCut only skips alpha === 0).
 */
function buildSharedPalette(
  frames: readonly PixelGrid[],
  width: number,
  height: number,
  alphaThreshold: number,
  maxColors: number,
): Rgb[] {
  const frameBytes = width * height * 4;
  const stacked = new Uint8ClampedArray(frameBytes * frames.length);
  frames.forEach((frame, frameIndex) => {
    const target = frameIndex * frameBytes;
    const source = frame.data;
    for (let offset = 0; offset < source.length; offset += 4) {
      const opaque = (source[offset + 3] as number) >= alphaThreshold;
      stacked[target + offset] = opaque ? (source[offset] as number) : 0;
      stacked[target + offset + 1] = opaque ? (source[offset + 1] as number) : 0;
      stacked[target + offset + 2] = opaque ? (source[offset + 2] as number) : 0;
      stacked[target + offset + 3] = opaque ? 255 : 0;
    }
  });
  const palette = medianCut({ width, height: height * frames.length, data: stacked }, maxColors);
  return palette.colors.map((color) => ({ r: color.r, g: color.g, b: color.b }));
}

function nearestColorIndex(
  cache: Map<number, number>,
  palette: readonly Rgb[],
  r: number,
  g: number,
  b: number,
  key: number,
): number {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < palette.length; index += 1) {
    const color = palette[index] as Rgb;
    const dr = r - color.r;
    const dg = g - color.g;
    const db = b - color.b;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  cache.set(key, best);
  return best;
}

/**
 * Encodes frames as an animated GIF89a file (pure JS, zero native
 * dependencies).
 *
 * - The global color table holds the exact colors when the frames use at most
 *   256 opaque colors (255 plus one transparency slot when any pixel is
 *   transparent); otherwise a shared Median-Cut palette is built across all
 *   frames and pixels are mapped to the nearest color.
 * - Pixels with alpha below `alphaThreshold` become transparent; the
 *   transparent index is the last table entry and such frames use disposal
 *   "restore to background" so transparent areas never smear. Fully opaque
 *   animations use disposal "do not dispose".
 * - Frame delays are `round(100 / fps)` centiseconds, clamped to 1-65535.
 * - A NETSCAPE2.0 looping extension is written for animations of two or more
 *   frames. Output is fully deterministic for identical input.
 */
export function encodeGif(frames: readonly PixelGrid[], options: GifEncodeOptions = {}): Uint8Array {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new RangeError('encodeGif requires at least one frame.');
  }
  const first: unknown = frames[0];
  if (first === null || typeof first !== 'object') {
    throw new TypeError('frame 0 must be a PixelGrid.');
  }
  const { width, height } = first as PixelGrid;
  if (!Number.isInteger(width) || width < 1 || width > MAX_GIF_DIMENSION) {
    throw new RangeError(
      `frame width must be an integer between 1 and ${MAX_GIF_DIMENSION} (received ${String(width)}).`,
    );
  }
  if (!Number.isInteger(height) || height < 1 || height > MAX_GIF_DIMENSION) {
    throw new RangeError(
      `frame height must be an integer between 1 and ${MAX_GIF_DIMENSION} (received ${String(height)}).`,
    );
  }
  const expectedBytes = width * height * 4;
  frames.forEach((frame, frameIndex) => {
    if (frame === null || typeof frame !== 'object') {
      throw new TypeError(`frame ${frameIndex} must be a PixelGrid.`);
    }
    if (frame.width !== width || frame.height !== height) {
      throw new RangeError(
        `frame ${frameIndex} is ${String(frame.width)}x${String(frame.height)}, expected ${width}x${height}; every GIF frame must have the same dimensions.`,
      );
    }
    if (frame.data.length !== expectedBytes) {
      throw new RangeError(
        `frame ${frameIndex} data length must be width * height * 4 = ${expectedBytes} (received ${frame.data.length}).`,
      );
    }
  });

  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object.');
  }
  const fps = options.fps ?? DEFAULT_GIF_FPS;
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0) {
    throw new RangeError(`fps must be a positive number (received ${String(options.fps)}).`);
  }
  const loop = options.loop ?? DEFAULT_GIF_LOOP;
  if (typeof loop !== 'number' || !Number.isInteger(loop) || loop < 0 || loop > MAX_GIF_UINT16) {
    throw new RangeError(
      `loop must be an integer between 0 and ${MAX_GIF_UINT16} (received ${String(options.loop)}).`,
    );
  }
  const alphaThreshold = options.alphaThreshold ?? DEFAULT_GIF_ALPHA_THRESHOLD;
  if (
    typeof alphaThreshold !== 'number' ||
    !Number.isInteger(alphaThreshold) ||
    alphaThreshold < 0 ||
    alphaThreshold > 255
  ) {
    throw new RangeError(
      `alphaThreshold must be an integer between 0 and 255 (received ${String(options.alphaThreshold)}).`,
    );
  }

  const delay = Math.min(MAX_GIF_UINT16, Math.max(1, Math.round(100 / fps)));

  // Pass 1: detect transparency and collect opaque colors (capped past the
  // 256-color table limit so we know early whether quantization is needed).
  const colors = new Map<number, Rgb>();
  let hasTransparent = false;
  for (const frame of frames) {
    const data = frame.data;
    for (let offset = 0; offset < data.length; offset += 4) {
      if ((data[offset + 3] as number) < alphaThreshold) {
        hasTransparent = true;
        continue;
      }
      if (colors.size >= COLOR_COLLECT_LIMIT) continue;
      const key =
        ((data[offset] as number) << 16) |
        ((data[offset + 1] as number) << 8) |
        (data[offset + 2] as number);
      if (!colors.has(key)) {
        colors.set(key, {
          r: data[offset] as number,
          g: data[offset + 1] as number,
          b: data[offset + 2] as number,
        });
      }
    }
  }

  const maxOpaqueColors = hasTransparent ? 255 : 256;
  let palette: Rgb[];
  let exactIndices: Map<number, number> | null = null;
  if (colors.size <= maxOpaqueColors) {
    palette = Array.from(colors.values());
    exactIndices = new Map<number, number>();
    let index = 0;
    for (const key of colors.keys()) {
      exactIndices.set(key, index);
      index += 1;
    }
  } else {
    palette = buildSharedPalette(frames, width, height, alphaThreshold, maxOpaqueColors);
  }

  const transparentIndex = hasTransparent ? palette.length : -1;
  const totalColors = Math.max(1, palette.length + (hasTransparent ? 1 : 0));
  let bits = 1;
  while (1 << bits < totalColors) bits += 1;
  const tableSize = 1 << bits;
  const minCodeSize = Math.max(2, bits);

  // Pass 2: map every pixel to a color table index.
  const nearestCache = new Map<number, number>();
  const indexedFrames = frames.map((frame) => {
    const data = frame.data;
    const indices = new Uint8Array(width * height);
    for (let pixel = 0, offset = 0; pixel < indices.length; pixel += 1, offset += 4) {
      if ((data[offset + 3] as number) < alphaThreshold) {
        indices[pixel] = hasTransparent ? transparentIndex : 0;
        continue;
      }
      const r = data[offset] as number;
      const g = data[offset + 1] as number;
      const b = data[offset + 2] as number;
      if (exactIndices !== null) {
        indices[pixel] = exactIndices.get((r << 16) | (g << 8) | b) as number;
      } else {
        indices[pixel] = nearestColorIndex(nearestCache, palette, r, g, b, (r << 16) | (g << 8) | b);
      }
    }
    return indices;
  });

  const disposal = hasTransparent ? 2 : 1;
  const transparentFlag = hasTransparent ? 1 : 0;
  const transparentIndexByte = hasTransparent ? transparentIndex : 0;
  const backgroundIndex = hasTransparent ? transparentIndex : 0;

  const writer = new ByteWriter();
  // Header + logical screen descriptor with a global color table.
  writer.ascii('GIF89a');
  writer.uint16(width);
  writer.uint16(height);
  writer.byte(0x80 | ((bits - 1) << 4) | (bits - 1));
  writer.byte(backgroundIndex);
  writer.byte(0);
  for (let index = 0; index < tableSize; index += 1) {
    const color = index < palette.length ? (palette[index] as Rgb) : null;
    writer.byte(color === null ? 0 : color.r);
    writer.byte(color === null ? 0 : color.g);
    writer.byte(color === null ? 0 : color.b);
  }

  if (frames.length > 1) {
    // NETSCAPE2.0 application extension: loop count (0 = forever).
    writer.byte(0x21);
    writer.byte(0xff);
    writer.byte(0x0b);
    writer.ascii('NETSCAPE2.0');
    writer.byte(0x03);
    writer.byte(0x01);
    writer.uint16(loop);
    writer.byte(0x00);
  }

  for (const indices of indexedFrames) {
    // Graphic control extension: disposal, delay, transparency.
    writer.byte(0x21);
    writer.byte(0xf9);
    writer.byte(0x04);
    writer.byte((disposal << 2) | transparentFlag);
    writer.uint16(delay);
    writer.byte(transparentIndexByte);
    writer.byte(0x00);
    // Image descriptor: full-frame, no local color table, not interlaced.
    writer.byte(0x2c);
    writer.uint16(0);
    writer.uint16(0);
    writer.uint16(width);
    writer.uint16(height);
    writer.byte(0x00);
    writer.byte(minCodeSize);
    writeSubBlocks(writer, lzwCompress(indices, minCodeSize));
  }

  writer.byte(0x3b);
  return writer.toUint8Array();
}
