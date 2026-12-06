import { nextTick, readonly, ref } from 'vue';

const active = ref(false);

export const announcementTransitionActive = readonly(active);

export async function openAnnouncementWithTransition(
  source: HTMLElement | null,
  id: string,
  navigate: () => Promise<unknown>
) {
  if (active.value) return;
  if (!source || !source.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await navigate();
    return;
  }

  const start = source.getBoundingClientRect();
  const style = getComputedStyle(source);
  const layer = source.cloneNode(true) as HTMLElement;
  const body = layer.querySelector('.announce-body');
  const sourceBody = source.querySelector('.announce-body');
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  Object.assign(layer.style, {
    position: 'fixed',
    zIndex: '10000',
    left: '0',
    top: '0',
    width: `${start.width}px`,
    height: `${start.height}px`,
    minHeight: '0',
    transform: `translate3d(${start.left}px, ${start.top}px, 0)`,
    borderRadius: style.borderRadius,
    background: style.background,
    color: style.color,
    pointerEvents: 'none'
  });
  document.body.append(layer);
  if (body && sourceBody) body.scrollTop = sourceBody.scrollTop;

  active.value = true;
  try {
    const failure = await navigate();
    if (failure) return;
    await nextTick();
    const target = document.querySelector<HTMLElement>(
      `[data-announcement-card="${CSS.escape(id)}"]`
    );
    if (!target) return;
    const end = target.getBoundingClientRect();
    if (!end.width || !end.height) return;
    const duration = 360;
    const targetRadius = getComputedStyle(target).borderRadius;
    const reveal = target.animate(
      [{ opacity: 0, offset: 0 }, { opacity: 0, offset: 0.32 }, { opacity: 1 }],
      {
        duration,
        easing: 'ease-out'
      }
    );
    const morph = layer.animate(
      [
        {
          transform: layer.style.transform,
          width: layer.style.width,
          height: layer.style.height,
          borderRadius: layer.style.borderRadius,
          opacity: 1
        },
        { opacity: 1, offset: 0.5 },
        {
          transform: `translate3d(${end.left}px, ${end.top}px, 0)`,
          width: `${end.width}px`,
          height: `${end.height}px`,
          borderRadius: targetRadius,
          opacity: 0
        }
      ],
      { duration, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)', fill: 'forwards' }
    );
    await Promise.allSettled([morph.finished, reveal.finished]);
  } finally {
    layer.remove();
    active.value = false;
  }
}
