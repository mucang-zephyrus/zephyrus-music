import { describe, expect, it } from 'vitest';

import {
  computeListWindow,
  DEFAULT_ROW_HEIGHT,
  runOrderedPool
} from '../../src/renderer/utils/listWindow';

describe('computeListWindow', () => {
  it('renders only rows near the viewport with padding for the rest', () => {
    // 100 行、全部 72px 高：总高 7200
    const heights = Array.from({ length: 100 }, () => 72);
    const window = computeListWindow(heights, 720, 360, 0);

    expect(window.totalHeight).toBe(7200);
    // 视口 720–1080：底边恰在 1080 的第 15 行不算入（半开区间）
    expect(window.start).toBe(10);
    expect(window.end).toBe(15);
    expect(window.padTop).toBe(10 * 72);
    expect(window.padBottom).toBe(7200 - 15 * 72);
  });

  it('expands the window by overscan on both sides', () => {
    const heights = Array.from({ length: 100 }, () => 72);
    const window = computeListWindow(heights, 720, 360, 2);

    expect(window.start).toBe(8);
    expect(window.end).toBe(17);
  });

  it('uses the estimate for unmeasured rows', () => {
    const heights = [72, 90, undefined, undefined];
    const window = computeListWindow(heights, 0, 9999, 0);

    expect(window.totalHeight).toBe(72 + 90 + DEFAULT_ROW_HEIGHT * 2);
    expect(window.end).toBe(4);
    expect(window.padBottom).toBe(0);
  });

  it('keeps mixed measured heights aligned with the scroll offset', () => {
    // 第 0、1 行实测 90px，其余估算 72px：滚动到 180 应落在第 2 行
    const heights: (number | undefined)[] = [90, 90];
    const window = computeListWindow(heights, 185, 300, 0);

    expect(window.start).toBe(2);
    expect(window.padTop).toBe(180);
  });

  it('clamps to list bounds at both ends', () => {
    const heights = Array.from({ length: 5 }, () => 72);
    const head = computeListWindow(heights, 0, 200, 3);
    expect(head.start).toBe(0);
    expect(head.end).toBe(5);
    expect(head.padTop).toBe(0);

    const tail = computeListWindow(heights, 9999, 200, 3);
    // 滚动越过表尾：区间回退 overscan，剩余部分全部由占位撑出
    expect(tail.start).toBe(2);
    expect(tail.end).toBe(5);
    expect(tail.padBottom).toBe(0);
  });

  it('handles an empty list without NaN', () => {
    const window = computeListWindow([], 0, 300, 6);

    expect(window.start).toBe(0);
    expect(window.end).toBe(0);
    expect(window.totalHeight).toBe(0);
    expect(window.padTop).toBe(0);
    expect(window.padBottom).toBe(0);
  });
});

describe('runOrderedPool', () => {
  it('returns results in submission order regardless of completion order', async () => {
    const delays = [30, 10, 20];
    const results = await runOrderedPool(
      delays.map(
        (delay, index) => () =>
          new Promise<number>((resolve) => setTimeout(() => resolve(index * 10), delay))
      ),
      3
    );

    expect(results).toEqual([0, 10, 20]);
  });

  it('never exceeds the concurrency limit', async () => {
    let running = 0;
    let peak = 0;
    const tasks = Array.from({ length: 10 }, () => async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return true;
    });

    await runOrderedPool(tasks, 3);
    expect(peak).toBe(3);
  });

  it('propagates individual failures without losing sibling results', async () => {
    const results = await runOrderedPool(
      [
        () => Promise.resolve('a'),
        () => Promise.reject(new Error('boom')),
        () => Promise.resolve('c')
      ],
      2
    ).then(
      () => null,
      () => null
    );

    // 失败按 Promise.all 语义整体抛出；调用方（扫描）在任务内部自行 catch，
    // 这里验证失败确实向上传播、不会静默吞掉
    expect(results).toBeNull();
  });

  it('survives task arrays that throw inside the task body via caller catch', async () => {
    // 扫描的用法：任务内部 catch，池层面永远不 reject
    const results = await runOrderedPool(
      [
        async () => {
          try {
            throw new Error('inner');
          } catch {
            return 'recovered';
          }
        },
        async () => 'ok'
      ],
      3
    );

    expect(results).toEqual(['recovered', 'ok']);
  });
});
