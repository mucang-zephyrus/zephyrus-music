import { describe, expect, it } from 'vitest';

import { resolveDockOffsets } from '../../src/renderer/composables/useControlsDock';

describe('resolveDockOffsets', () => {
  const viewport = 800;

  it('progress target keeps the legacy bar-bottom-to-viewport behavior', () => {
    // 进度条底边在 760 → 需下移 40 贴底
    expect(resolveDockOffsets('progress', viewport, 760, 120, 760)).toBe(40);
    // 底边已越过视口 → 0
    expect(resolveDockOffsets('progress', viewport, 810, 120, 810)).toBe(0);
  });

  it('offscreen target pushes the whole bar past the viewport', () => {
    // 底边恰好在视口底：整条高度 + 1px 余量
    expect(resolveDockOffsets('offscreen', viewport, 760, 120, 800)).toBe(121);
    // 底边已超出视口 30px：仍需整条高度 + 1
    expect(resolveDockOffsets('offscreen', viewport, 760, 120, 830)).toBe(121);
    // 底边悬在视口上方 50px：高度 + 50 + 1
    expect(resolveDockOffsets('offscreen', viewport, 760, 120, 750)).toBe(171);
  });

  it('offscreen hides every partially visible pixel even for tall bars', () => {
    // 半屏高的底栏（顶边在 100），底边 700 已在视口内：位移 = 高度 + 视口底距 + 1
    expect(resolveDockOffsets('offscreen', viewport, 760, 600, 700)).toBe(701);
  });
});
