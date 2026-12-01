import assert from "node:assert/strict";
import test from "node:test";
import type { PrinterProfileDto } from "@gastronomy/contracts";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { encodeEscPosRaster, thermalRasterWidth } from "./escpos-raster.ts";

const profile: PrinterProfileDto = {
  profileName: "Test",
  deviceName: "",
  mode: "ESC_POS",
  paperWidth: "58mm",
  charsPerLine: 32,
  copies: 1,
  cutter: false,
  cutMode: "PARTIAL",
  feedLinesBeforeCut: 0,
};

function stripe(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number],
) {
  const bitmap = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      bitmap.set(pixel(x, y), offset);
    }
  return { width, height, bitmap };
}

test("uses paper-specific thermal raster widths", () => {
  assert.equal(thermalRasterWidth(profile), 384);
  assert.equal(thermalRasterWidth({ ...profile, paperWidth: "80mm" }), 576);
  for (const paperWidth of ["A5", "A4"] as const)
    assert.throws(() => thermalRasterWidth({ ...profile, paperWidth }), /rollo/);
});

test("packs BGRA black pixels MSB-first and composites transparency as white", () => {
  const image = stripe(384, 1, (x) =>
    x === 0 ? [0, 0, 0, 255] : x === 1 ? [0, 0, 0, 0] : [255, 255, 255, 255],
  );
  const output = encodeEscPosRaster([image], profile);
  assert.deepEqual([...output.subarray(0, 2)], [0x1b, 0x40]);
  assert.deepEqual(
    [...output.subarray(2, 10)],
    [0x1d, 0x76, 0x30, 0, 48, 0, 1, 0],
  );
  assert.equal(output[10], 0x80);
  assert.equal(output.length, 10 + 48);
});

for (const [paperWidth, width, expectedHeights] of [
  ["58mm", 384, [85, 43, 13]],
  ["80mm", 576, [56, 56, 16, 13]],
] as const) {
  test(`${paperWidth} limits each full raster frame to 4 KiB and preserves rows, copies and finish commands`, () => {
    const white: [number, number, number, number] = [255, 255, 255, 255];
    const black: [number, number, number, number] = [0, 0, 0, 255];
    const mark = (row: number) => (row * 13) % width;
    const image = [0, 128].map((start) =>
      stripe(width, start === 0 ? 128 : 13, (x, y) =>
        x === mark(start + y) ? black : white,
      ),
    );
    const output = encodeEscPosRaster(image, {
      ...profile,
      paperWidth,
      copies: 2,
      cutter: true,
      cutMode: "FULL",
      feedLinesBeforeCut: 2,
    });
    assert.deepEqual([...output.subarray(0, 2)], [0x1b, 0x40]);
    const rowBytes = width / 8;
    let cursor = 2;
    for (let copy = 0; copy < 2; copy += 1) {
      let row = 0;
      for (const height of expectedHeights) {
        assert.deepEqual(
          [...output.subarray(cursor, cursor + 8)],
          [0x1d, 0x76, 0x30, 0, rowBytes, 0, height, 0],
        );
        const frameBytes = 8 + rowBytes * height;
        assert.ok(frameBytes <= 4096);
        cursor += 8;
        for (let bandRow = 0; bandRow < height; bandRow += 1, row += 1) {
          const expectedRow = Buffer.alloc(rowBytes);
          const x = mark(row);
          expectedRow[x >>> 3] = 0x80 >>> (x % 8);
          assert.deepEqual(output.subarray(cursor, cursor + rowBytes), expectedRow);
          cursor += rowBytes;
        }
      }
      assert.equal(row, 141);
      assert.deepEqual(
        [...output.subarray(cursor, cursor + 5)],
        [0x0a, 0x0a, 0x1d, 0x56, 0],
      );
      cursor += 5;
    }
    assert.equal(cursor, output.length);
  });
}

test("encodes short test strips and rejects malformed or excessive input", () => {
  const short = stripe(576, 2, () => [0, 0, 0, 255]);
  const output = encodeEscPosRaster([short], {
    ...profile,
    paperWidth: "80mm",
    cutter: true,
  });
  assert.deepEqual(
    [...output.subarray(2, 10)],
    [0x1d, 0x76, 0x30, 0, 72, 0, 2, 0],
  );
  assert.throws(
    () =>
      encodeEscPosRaster([{ ...short, width: 384 }], {
        ...profile,
        paperWidth: "80mm",
      }),
    /ancho/,
  );
  assert.throws(
    () =>
      encodeEscPosRaster([{ ...short, bitmap: Buffer.alloc(1) }], {
        ...profile,
        paperWidth: "80mm",
      }),
    /exactamente/,
  );
  assert.throws(
    () =>
      encodeEscPosRaster(
        [
          {
            width: 384,
            height: 24_001,
            bitmap: Buffer.alloc(384 * 24_001 * 4),
          },
        ],
        profile,
      ),
    /supera/,
  );
});

test("never submits blank capture or an empty paper cut", () => {
  assert.throws(() => encodeEscPosRaster([], profile), /en blanco/);
  assert.throws(
    () =>
      encodeEscPosRaster(
        [stripe(384, 16, () => [255, 255, 255, 255])],
        profile,
      ),
    /en blanco/,
  );
});

test("keeps gray dividers visible with the same dot pattern across capture stripes", () => {
  const gray = (): [number, number, number, number] => [153, 153, 153, 255];
  const whole = encodeEscPosRaster([stripe(384, 2, gray)], profile);
  const split = encodeEscPosRaster(
    [stripe(384, 1, gray), stripe(384, 1, gray)],
    profile,
  );
  assert.equal(whole[10], 0x55);
  assert.equal(whole[10 + 48], 0xaa);
  assert.equal(split[10 + 48 + 8], whole[10 + 48]);
});
