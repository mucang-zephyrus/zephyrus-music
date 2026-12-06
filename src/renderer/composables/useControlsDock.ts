import { computed, type CSSProperties, onBeforeUnmount, onMounted, ref } from 'vue';

/** 隐藏目标：'progress' 进度条下沿贴住屏幕底边（横屏常显进度用）；'offscreen' 整条移出屏幕 */
export type DockTarget = 'progress' | 'offscreen';

/**
 * 按隐藏目标计算需要的位移量（纯函数，便于单测）。
 * @param viewportHeight 视口高度
 * @param progressBottom 进度条底边在视口中的「未位移」坐标
 * @param dockHeight 底栏整体高度（offsetHeight，不受 transform 影响）
 * @param dockBottom 底栏底边在视口中的「未位移」坐标
 */
export function resolveDockOffsets(
  target: DockTarget,
  viewportHeight: number,
  progressBottom: number,
  dockHeight: number,
  dockBottom: number
): number {
  if (target === 'offscreen') {
    // 需要位移 = 自身高度 + 底边超出视口的部分 + 1px 余量，保证整条完全不可见
    return Math.round(dockHeight) + Math.ceil(Math.max(0, viewportHeight - dockBottom)) + 1;
  }
  return Math.max(0, Math.round(viewportHeight - progressBottom));
}

/**
 * 播放控件「下移贴底」隐藏模式
 *
 * 自动隐藏时控件不再淡出，而是整体下移：默认把进度条贴住屏幕底边；
 * target 为 'offscreen' 时下移整条高度，让底栏完全移出屏幕。
 * 位移用 transform 呈现，测量时扣除位移宿主的实时 Y 偏移，
 * 动画过半或隐藏时仍可重新测量。
 */
export function useControlsDock(
  getProgressEl: () => HTMLElement | null,
  options: {
    /** 控件当前是否应隐藏 */
    hidden: () => boolean;
    /** dock 是否生效（常显模式/面板打开时为 false） */
    enabled: () => boolean;
    getDockEl: () => HTMLElement | null;
    /** 隐藏目标，缺省 'progress'（旧行为） */
    target?: () => DockTarget;
  }
) {
  const shift = ref(0);
  let frame = 0;
  let resizeObserver: ResizeObserver | undefined;
  let observed: HTMLElement | null = null;

  const measure = () => {
    frame = 0;
    if (!options.enabled()) return;
    const el = getProgressEl();
    const dock = options.getDockEl();
    if (!el || !dock) return;
    const progressRect = el.getBoundingClientRect();
    if (progressRect.width <= 0) return;
    const transform = getComputedStyle(dock).transform;
    const translateY = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
    const dockRect = dock.getBoundingClientRect();
    shift.value = resolveDockOffsets(
      options.target?.() ?? 'progress',
      window.innerHeight,
      progressRect.bottom - translateY,
      dock.offsetHeight,
      dockRect.bottom - translateY
    );
  };

  const scheduleMeasure = () => {
    // 宿主元素可能在挂载后才出现，随测量调度切换观察对象
    const dock = options.getDockEl();
    if (dock !== observed) {
      if (observed) resizeObserver?.unobserve(observed);
      observed = dock;
      if (dock) resizeObserver?.observe(dock);
    }
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  };

  const dockStyle = computed<CSSProperties>(() => {
    const active = options.hidden() && options.enabled() && shift.value > 0;
    return {
      transform: active ? `translate3d(0, ${shift.value}px, 0)` : undefined
    };
  });

  const dockActive = computed(() => options.hidden() && options.enabled() && shift.value > 0);

  onMounted(() => {
    resizeObserver = new ResizeObserver(scheduleMeasure);
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('orientationchange', scheduleMeasure);
    scheduleMeasure();
  });

  onBeforeUnmount(() => {
    if (frame) cancelAnimationFrame(frame);
    resizeObserver?.disconnect();
    window.removeEventListener('resize', scheduleMeasure);
    window.removeEventListener('orientationchange', scheduleMeasure);
  });

  return { dockStyle, dockActive, dockShift: shift, scheduleMeasure };
}
