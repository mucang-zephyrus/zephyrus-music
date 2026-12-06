import { describe, expect, it } from 'vitest';

import {
  shouldCommitMobilePageSwipe,
  shouldOpenMobilePlayer
} from '../../src/renderer/utils/mobileGestureThresholds';

describe('mobile gesture thresholds', () => {
  // 现行阈值：位移 ≥ 视口 14% 或 |速度| ≥ 0.24（a42c864 跟手变形重设计后的口径）
  it('commits a page swipe at 14 percent or sufficient projected velocity', () => {
    // 360 × 0.14 = 50.4，取避开浮点边界的两侧值
    expect(shouldCommitMobilePageSwipe(50, 360, 0.1)).toBe(false);
    expect(shouldCommitMobilePageSwipe(51, 360, 0.1)).toBe(true);
    expect(shouldCommitMobilePageSwipe(24, 360, -0.239)).toBe(false);
    expect(shouldCommitMobilePageSwipe(24, 360, -0.55)).toBe(true);
  });

  it('never commits past the first or last page', () => {
    expect(shouldCommitMobilePageSwipe(200, 360, 1, false)).toBe(false);
  });

  it('opens the player from half progress or upward release velocity', () => {
    expect(shouldOpenMobilePlayer(0.499, 0.549)).toBe(false);
    expect(shouldOpenMobilePlayer(0.5, 0)).toBe(true);
    expect(shouldOpenMobilePlayer(0.1, 0.55)).toBe(true);
  });
});
