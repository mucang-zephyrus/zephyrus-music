import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import {
  inspectStyleFontWeight,
  resolveStyleFontWeight,
  styleFontWeightDescriptor
} from '@/utils/styleFontWeight';

async function font(name: string) {
  const bytes = await readFile(`${process.cwd()}/src/renderer/assets/fonts/${name}`);
  return inspectStyleFontWeight(Uint8Array.from(bytes).buffer);
}

describe('imported player style font weights', () => {
  it('uses the real axis and clamps saved weights to it', async () => {
    const weight = await font('NotoSerifSC-VF.ttf');
    expect(weight).toEqual({ min: 200, default: 200, max: 900 });
    expect(styleFontWeightDescriptor(weight)).toBe('200 900');
    expect([100, 550, 1000].map((value) => resolveStyleFontWeight(value, weight))).toEqual([
      200, 550, 900
    ]);
  });

  it.each(['MaShanZheng-Regular.ttf', 'TangXianBinSong-2.otf', 'SmileySans-Oblique.woff2'])(
    'does not try to change a fixed weight: %s',
    async (name) => {
      const weight = await font(name);
      expect(weight).toEqual({ min: 400, default: 400, max: 400 });
      expect(styleFontWeightDescriptor(weight)).toBe('400');
      expect(resolveStyleFontWeight(900, weight)).toBe(400);
    }
  );

  it('falls back to normal when metadata is not readable', async () => {
    expect(await inspectStyleFontWeight(new ArrayBuffer(16))).toEqual({
      min: 400,
      default: 400,
      max: 400
    });
  });
});
