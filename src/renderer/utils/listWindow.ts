/**
 * 窗口化列表的纯计算
 *
 * 本地曲库可能有上千首，整表渲染会在主线程建几万个节点。
 * 这里只做数学：给出行高（未量测的行用估算值）、滚动位置与视口高度，
 * 输出应渲染的行区间与上下占位高度。测量与渲染归宿主组件。
 */

export interface ListWindow {
  /** 渲染区间起点（含），已回退 overscan 行 */
  start: number;
  /** 渲染区间终点（不含），已越过视口 overscan 行 */
  end: number;
  /** 区间上方的占位高度 */
  padTop: number;
  /** 区间下方的占位高度 */
  padBottom: number;
  /** 全表高度（含估算行） */
  totalHeight: number;
}

/** 未量测行的默认行高：.song-item 12px 内边距 + 48px 封面行 */
export const DEFAULT_ROW_HEIGHT = 72;

export function computeListWindow(
  heights: readonly (number | undefined)[],
  scrollTop: number,
  viewportHeight: number,
  overscan = 6,
  estimate = DEFAULT_ROW_HEIGHT
): ListWindow {
  const count = heights.length;
  // 行起点前缀和：offsets[i] = 第 i 行的顶部坐标
  const offsets = new Array<number>(count + 1);
  offsets[0] = 0;
  for (let i = 0; i < count; i++) {
    offsets[i + 1] = offsets[i] + (heights[i] ?? estimate);
  }
  const totalHeight = offsets[count];
  // 二分找第一个底边越过 scrollTop 的行
  let low = 0;
  let high = count - 1;
  let first = count;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (offsets[mid + 1] > scrollTop) {
      first = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  let end = first;
  while (end < count && offsets[end] < scrollTop + Math.max(0, viewportHeight)) end++;
  const start = Math.max(0, first - overscan);
  end = Math.min(count, end + overscan);
  return {
    start,
    end,
    padTop: offsets[start],
    padBottom: Math.max(0, totalHeight - offsets[end]),
    totalHeight
  };
}

/**
 * 有序并发池：以固定并发数按顺序消费任务，保持结果顺序。
 * 用于本地扫描的元数据读取——原实现逐文件 await，吞吐受单次桥往返限制。
 * 单个任务失败不影响其他任务（失败值原样出现在结果里，由调用方判定）。
 */
export async function runOrderedPool<T>(
  tasks: readonly (() => Promise<T>)[],
  concurrency: number
): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, tasks.length)) },
    async () => {
      while (next < tasks.length) {
        const index = next++;
        results[index] = await tasks[index]();
      }
    }
  );
  await Promise.all(workers);
  return results;
}
