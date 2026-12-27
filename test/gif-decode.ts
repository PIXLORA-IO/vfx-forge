/**
 * Minimal, independent GIF89a decoder used only by the test-suite to verify
 * `encodeGif` output: header/screen descriptor, global/local color tables,
 * extensions, sub-blocks, LZW decompression with code-size growth and table
 * resets, and frame compositing with transparency and disposal.
 */

export interface DecodedGifFrame {
  left: number;
  top: number;
  width: number;
  height: number;
  delayCentiseconds: number;
  disposal: number;
  transparentIndex: number | null;
  userInput: boolean;
  minCodeSize: number;
  /** Raw color-table indices for the frame's image data, row-major. */
  indices: number[];
  /** Composited canvas (width * height * 4 RGBA bytes) as displayed for this frame. */
  canvas: Uint8ClampedArray;
}

export interface DecodedGif {
  signature: string;
  width: number;
  height: number;
  backgroundIndex: number;
  aspectRatio: number;
  globalPalette: Array<[number, number, number]>;
  loopCount: number | null;
  frames: DecodedGifFrame[];
  /** Number of table-reset clear codes encountered while decoding (first per frame excluded). */
  tableResets: number;
}

function uint16(bytes: Uint8Array, offset: number): number {
  if (offset + 1 >= bytes.length) throw new Error('Unexpected end of GIF data.');
  return (bytes[offset] as number) | ((bytes[offset + 1] as number) << 8);
}

function readPalette(bytes: Uint8Array, offset: number, entries: number): {
  palette: Array<[number, number, number]>;
  next: number;
} {
  if (offset + entries * 3 > bytes.length) throw new Error('Unexpected end of GIF color table.');
  const palette: Array<[number, number, number]> = [];
  for (let index = 0; index < entries; index += 1) {
    const base = offset + index * 3;
    palette.push([
      bytes[base] as number,
      bytes[base + 1] as number,
      bytes[base + 2] as number,
    ]);
  }
  return { palette, next: offset + entries * 3 };
}

function readSubBlocks(bytes: Uint8Array, start: number): { data: Uint8Array; next: number } {
  const chunks: Uint8Array[] = [];
  let offset = start;
  for (;;) {
    if (offset >= bytes.length) throw new Error('Unexpected end of GIF sub-blocks.');
    const size = bytes[offset] as number;
    offset += 1;
    if (size === 0) break;
    if (offset + size > bytes.length) throw new Error('GIF sub-block overruns the file.');
    chunks.push(bytes.subarray(offset, offset + size));
    offset += size;
  }
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const data = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    data.set(chunk, cursor);
    cursor += chunk.length;
  }
  return { data, next: offset };
}

/** Decodes a GIF LZW bitstream into color-table indices. */
export function decodeLzw(
  minCodeSize: number,
  bytes: Uint8Array,
  expectedLength: number,
): { indices: number[]; resets: number } {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const stack: number[] = [];
  const indices: number[] = [];
  let codeSize = minCodeSize + 1;
  let nextCode = clearCode + 2;
  let previous = -1;
  let previousFirst = 0;
  let bitPosition = 0;
  let resets = 0;

  const readCode = (): number => {
    let code = 0;
    for (let bit = 0; bit < codeSize; bit += 1) {
      const byteIndex = bitPosition >> 3;
      if (byteIndex >= bytes.length) {
        throw new Error('GIF LZW stream ended before the end code.');
      }
      const bitValue = ((bytes[byteIndex] as number) >> (bitPosition & 7)) & 1;
      code |= bitValue << bit;
      bitPosition += 1;
    }
    return code;
  };

  for (;;) {
    const code = readCode();
    if (code === clearCode) {
      if (previous !== -1) resets += 1;
      codeSize = minCodeSize + 1;
      nextCode = clearCode + 2;
      previous = -1;
      continue;
    }
    if (code === endCode) break;
    if (code > nextCode || (code === nextCode && previous === -1)) {
      throw new Error(`Invalid GIF LZW code ${code} (next code is ${nextCode}).`);
    }
    let current = code;
    if (current === nextCode) {
      // KwKwK case: the entry being read is the one about to be added.
      stack.push(previousFirst);
      current = previous;
    }
    while (current >= clearCode) {
      if (current >= nextCode) {
        throw new Error(`Invalid GIF LZW prefix chain at code ${current}.`);
      }
      stack.push(suffix[current] as number);
      current = prefix[current] as number;
    }
    const first = current;
    stack.push(first);
    while (stack.length > 0) {
      indices.push(stack.pop() as number);
    }
    if (previous !== -1 && nextCode < 4096) {
      prefix[nextCode] = previous;
      suffix[nextCode] = first;
      nextCode += 1;
      if (nextCode === (1 << codeSize) && codeSize < 12) {
        codeSize += 1;
      }
    }
    previousFirst = first;
    previous = code;
  }

  if (indices.length !== expectedLength) {
    throw new Error(`GIF LZW decoded ${indices.length} pixels, expected ${expectedLength}.`);
  }
  // Leftover padding bits in the final byte must be zero (fewer than 8).
  const usedBits = bitPosition;
  const totalBits = bytes.length * 8;
  if (totalBits - usedBits >= 8) {
    throw new Error('GIF LZW stream has trailing bytes after the end code.');
  }
  return { indices, resets };
}

export function decodeGif(input: Uint8Array): DecodedGif {
  const bytes = input;
  if (bytes.length < 13) throw new Error('GIF data is too short.');
  const signature = String.fromCharCode(...bytes.subarray(0, 6));
  if (signature !== 'GIF89a') throw new Error(`Unexpected GIF signature "${signature}".`);
  const width = uint16(bytes, 6);
  const height = uint16(bytes, 8);
  const packed = bytes[10] as number;
  const backgroundIndex = bytes[11] as number;
  const aspectRatio = bytes[12] as number;
  if ((packed & 0x80) === 0) throw new Error('Test decoder expects a global color table.');

  let offset = 13;
  const globalEntries = 1 << ((packed & 0x07) + 1);
  const globalTable = readPalette(bytes, offset, globalEntries);
  offset = globalTable.next;

  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames: DecodedGifFrame[] = [];
  let loopCount: number | null = null;
  let tableResets = 0;

  let pendingGce: {
    disposal: number;
    delay: number;
    transparentIndex: number | null;
    userInput: boolean;
  } = { disposal: 0, delay: 0, transparentIndex: null, userInput: false };

  let sawTrailer = false;
  while (offset < bytes.length && !sawTrailer) {
    const marker = bytes[offset] as number;
    offset += 1;
    if (marker === 0x3b) {
      sawTrailer = true;
      break;
    }
    if (marker === 0x21) {
      const label = bytes[offset] as number;
      offset += 1;
      if (label === 0xf9) {
        if (bytes[offset] !== 4) throw new Error('Graphic control extension must be 4 bytes.');
        const gcePacked = bytes[offset + 1] as number;
        const delay = uint16(bytes, offset + 2);
        const transparentIndex = bytes[offset + 4] as number;
        if (bytes[offset + 5] !== 0) throw new Error('Graphic control extension is not terminated.');
        const hasTransparency = (gcePacked & 0x01) === 1;
        pendingGce = {
          disposal: (gcePacked >> 2) & 0x07,
          delay,
          transparentIndex: hasTransparency ? transparentIndex : null,
          userInput: (gcePacked & 0x02) !== 0,
        };
        offset += 6;
      } else if (label === 0xff) {
        const blockSize = bytes[offset] as number;
        offset += 1;
        const appId = String.fromCharCode(...bytes.subarray(offset, offset + blockSize));
        offset += blockSize;
        const blocks = readSubBlocks(bytes, offset);
        offset = blocks.next;
        if (appId === 'NETSCAPE2.0' && blocks.data.length >= 3 && blocks.data[0] === 1) {
          loopCount = (blocks.data[1] as number) | ((blocks.data[2] as number) << 8);
        }
      } else {
        const blocks = readSubBlocks(bytes, offset);
        offset = blocks.next;
      }
      continue;
    }
    if (marker === 0x2c) {
      const left = uint16(bytes, offset);
      const top = uint16(bytes, offset + 2);
      const frameWidth = uint16(bytes, offset + 4);
      const frameHeight = uint16(bytes, offset + 6);
      const imagePacked = bytes[offset + 8] as number;
      offset += 9;
      let palette = globalTable.palette;
      if ((imagePacked & 0x80) !== 0) {
        const localEntries = 1 << ((imagePacked & 0x07) + 1);
        const localTable = readPalette(bytes, offset, localEntries);
        palette = localTable.palette;
        offset = localTable.next;
      }
      const minCodeSize = bytes[offset] as number;
      offset += 1;
      const blocks = readSubBlocks(bytes, offset);
      offset = blocks.next;
      const decoded = decodeLzw(minCodeSize, blocks.data, frameWidth * frameHeight);
      tableResets += decoded.resets;

      const before = new Uint8ClampedArray(canvas);
      const { disposal, delay, transparentIndex, userInput } = pendingGce;
      for (let y = 0; y < frameHeight; y += 1) {
        for (let x = 0; x < frameWidth; x += 1) {
          const index = decoded.indices[y * frameWidth + x] as number;
          if (transparentIndex !== null && index === transparentIndex) continue;
          const color = palette[index];
          if (color === undefined) {
            throw new Error(`Pixel index ${index} is outside the color table (${palette.length}).`);
          }
          const target = ((top + y) * width + (left + x)) * 4;
          canvas[target] = color[0];
          canvas[target + 1] = color[1];
          canvas[target + 2] = color[2];
          canvas[target + 3] = 255;
        }
      }
      frames.push({
        left,
        top,
        width: frameWidth,
        height: frameHeight,
        delayCentiseconds: delay,
        disposal,
        transparentIndex,
        userInput,
        minCodeSize,
        indices: decoded.indices,
        canvas: new Uint8ClampedArray(canvas),
      });

      if (disposal === 2) {
        for (let y = 0; y < frameHeight; y += 1) {
          for (let x = 0; x < frameWidth; x += 1) {
            const target = ((top + y) * width + (left + x)) * 4;
            canvas[target] = 0;
            canvas[target + 1] = 0;
            canvas[target + 2] = 0;
            canvas[target + 3] = 0;
          }
        }
      } else if (disposal === 3) {
        canvas.set(before);
      }
      pendingGce = { disposal: 0, delay: 0, transparentIndex: null, userInput: false };
      continue;
    }
    throw new Error(`Unexpected GIF block marker 0x${marker.toString(16)} at offset ${offset - 1}.`);
  }

  if (!sawTrailer) throw new Error('GIF trailer 0x3B is missing.');
  if (offset !== bytes.length) throw new Error('GIF has trailing bytes after the trailer.');

  return {
    signature,
    width,
    height,
    backgroundIndex,
    aspectRatio,
    globalPalette: globalTable.palette,
    loopCount,
    frames,
    tableResets,
  };
}
