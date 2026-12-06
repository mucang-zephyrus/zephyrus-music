import {
  DomLyricPlayer,
  LayoutReason,
  type LyricLine,
  MediaTime
} from '@applemusic-like-lyrics/core';
import * as core from '@applemusic-like-lyrics/core';

import type { IndexedAmllLyricLine } from './amllLyricAdapter';

// Private DOM Core 0.6.0 contracts, guarded by scripts/vite-amll-incremental.ts.
type SpringPosition = {
  getCurrentPosition(): number;
  setPosition(position: number): void;
  queuePosition?: unknown;
};
type Line = {
  built: boolean;
  getLine(): IndexedAmllLyricLine;
  getElement(): HTMLElement;
  enable(): void;
  disable(): void;
  dispose(): void;
};
type Size = [number, number];
type Group = {
  mainLine: Line;
  bgLine?: Line;
  bgWrapper?: HTMLElement;
  element: HTMLElement;
  posY: SpringPosition;
  bgSlideY: SpringPosition;
  top: number;
  isBgFirst: boolean;
  isUiDirty: boolean;
  lastIsActive?: boolean;
  lastBgIsHidden?: boolean;
  lastBgSlideYNum: number;
  addBgLine(line: Line): void;
  isInRenderRange(includeOverscan?: boolean): boolean;
  onLineSizeChange(size: Size): void;
  dispose(): void;
};
type Bounds = { startTime: MediaTime; endTime: MediaTime };
type CoreView = {
  isNonDynamic: boolean;
  hasDuetLine: boolean;
  processedLines: IndexedAmllLyricLine[];
  currentLyricGroups: Group[];
  dataManager: { setOriginalLines(lines: LyricLine[]): void };
  timelineController: {
    getSnapshot(): {
      highlightedGroups: ReadonlySet<number>;
      activeInterlude?: unknown;
      isEndOfSong: boolean;
    };
    setTimeBounds(bounds: Bounds[]): void;
    sync(time: MediaTime, seek: boolean): void;
  };
  interludeDots: { syncClock(time: MediaTime): void };
  scrollState: { isAutoAlignSuspended: boolean };
  scrollEngine: { offset: number; touchState: { startOffset: number } };
  focusController: {
    target:
      | { type: 'line'; index: number }
      | { type: 'interlude'; anchorIndex: number }
      | { type: 'bottom' };
  };
  resizeObserver: ResizeObserver;
  lyricLinesIndexes: WeakMap<Line, number>;
  lyricGroupIndexMap: WeakMap<Group, number>;
  lyricGroupElementMap: WeakMap<HTMLElement, Group>;
  lyricGroupSize: WeakMap<Group, Size>;
  defaultLineHeight: number;
  layoutCalculator: {
    initHeights(count: number, fallback: number): void;
    setLineHeight(index: number, height: number): void;
  };
  updateSpringParams(interlude: boolean, seek: boolean, end: boolean): void;
};
const { ZephyrusAmllLine, ZephyrusAmllGroup, zephyrusAmllClasses } = core as unknown as {
  ZephyrusAmllLine: new (player: DomLyricPlayer, line: LyricLine) => Line;
  ZephyrusAmllGroup: new (player: DomLyricPlayer, main: Line) => Group;
  zephyrusAmllClasses: { hasDuetLine: string };
};

export function amllLineIdentity(line: IndexedAmllLyricLine): string {
  return JSON.stringify([
    line.startTime,
    line.__zephyrusInferredEnd ? null : line.endTime,
    line.isBG,
    line.isDuet,
    line.words.map((word) => [
      word.word,
      word.startTime,
      line.__zephyrusInferredEnd ? null : word.endTime,
      word.ruby,
      word.romanWord,
      word.obscene
    ])
  ]);
}

function processedGroups(lines: IndexedAmllLyricLine[]) {
  const groups: Array<{ main: IndexedAmllLyricLine; background?: IndexedAmllLyricLine }> = [];
  for (const line of lines) {
    const previous = groups.at(-1);
    if (line.isBG && previous) previous.background = line;
    else groups.push({ main: line });
  }
  return groups.sort((a, b) => a.main.startTime - b.main.startTime);
}

function updateSubLines(handle: Line, next: IndexedAmllLyricLine, fading: Set<HTMLElement>) {
  const line = handle.getLine();
  line.__zephyrusSourceIndex = next.__zephyrusSourceIndex;
  line.__zephyrusOriginalIndex = next.__zephyrusOriginalIndex;
  for (const [index, key] of [
    [1, 'translatedLyric'],
    [2, 'romanLyric']
  ] as const) {
    if (line[key] === next[key]) continue;
    const isNew = !line[key] && !!next[key];
    line[key] = next[key];
    if (!handle.built) continue;
    const element = handle.getElement().children[index] as HTMLElement;
    element.textContent = next[key];
    if (isNew) fading.add(element);
  }
}

function replaceBackground(view: CoreView, group: Group, next: Line | undefined) {
  if (group.bgWrapper) {
    view.resizeObserver.unobserve(group.bgWrapper);
    view.lyricGroupElementMap.delete(group.bgWrapper);
    group.bgWrapper.remove();
  }
  if (group.bgLine) {
    view.lyricLinesIndexes.delete(group.bgLine);
    group.bgLine.dispose();
  }
  group.bgLine = undefined;
  group.bgWrapper = undefined;
  group.isBgFirst = false;
  group.lastIsActive = undefined;
  group.lastBgIsHidden = undefined;
  group.lastBgSlideYNum = -9999;
  group.bgSlideY.setPosition(-80);
  if (next) group.addBgLine(next);
}

function measureMountedGroups(view: CoreView) {
  // Read geometry before updating Core state. Seed heights in the same frame so
  // adding a subline does not first animate toward an obsolete layout.
  const sizes = view.currentLyricGroups.map((group): Size | undefined =>
    group.element.isConnected ? [group.element.offsetWidth, group.element.offsetHeight] : undefined
  );
  for (const [index, group] of view.currentLyricGroups.entries()) {
    const measured = sizes[index];
    const cached = view.lyricGroupSize.get(group);
    if (measured?.[1] && (!cached || cached[0] !== measured[0] || cached[1] !== measured[1])) {
      view.lyricGroupSize.set(group, measured);
      group.onLineSizeChange(measured);
    }
    const height = (measured?.[1] ? measured : cached)?.[1];
    if (height) view.layoutCalculator.setLineHeight(index, height);
  }
}

export class IncrementalAmllPlayer extends DomLyricPlayer {
  private sourceKey: string | undefined;
  private previousLines: IndexedAmllLyricLine[] = [];

  setDisplayLines(lines: LyricLine[], sourceKey: string, time: number, reduceMotion: boolean) {
    const view = this as unknown as CoreView;
    const incoming = lines as IndexedAmllLyricLine[];
    const previous = this.previousLines;
    const sameSource = sourceKey === this.sourceKey;
    const previousMode = sameSource ? view.isNonDynamic : undefined;
    this.sourceKey = sourceKey;
    this.previousLines = incoming;
    if (!sameSource) {
      this.setLyricLines(lines, time);
      return;
    }
    view.dataManager.setOriginalLines(lines);
    if (view.isNonDynamic !== previousMode) {
      this.rebuildLyricView(time);
      return;
    }

    const oldGroups = view.currentLyricGroups;
    const oldHighlighted = new Set(
      [...view.timelineController.getSnapshot().highlightedGroups].map((index) => oldGroups[index])
    );
    const groupBuckets = new Map<string, Group[]>();
    const identity = (line: IndexedAmllLyricLine, originals: IndexedAmllLyricLine[]) =>
      amllLineIdentity(originals[line.__zephyrusSourceIndex] ?? line);
    for (const group of oldGroups) {
      const key = identity(group.mainLine.getLine(), previous);
      const bucket = groupBuckets.get(key);
      if (bucket) bucket.push(group);
      else groupBuckets.set(key, [group]);
    }

    const retained = new Set<Group>();
    const added = new Set<Group>();
    const fading = new Set<HTMLElement>();
    const addedBackgrounds = new Map<Group, Line>();
    let backgroundChanged = false;
    const nextGroups: Group[] = [];
    const bounds: Bounds[] = [];
    const lineIndexes = new Map(view.processedLines.map((line, index) => [line, index]));
    this.getElement().classList.toggle(zephyrusAmllClasses.hasDuetLine, view.hasDuetLine);
    for (const { main, background } of processedGroups(view.processedLines)) {
      const existing = groupBuckets.get(identity(main, incoming))?.shift();
      const previousBackground = existing?.bgLine?.getLine();
      const reuseBackground =
        previousBackground &&
        background &&
        identity(previousBackground, previous) === identity(background, incoming);
      const group = existing ?? new ZephyrusAmllGroup(this, new ZephyrusAmllLine(this, main));
      if (existing) {
        retained.add(existing);
        updateSubLines(existing.mainLine, main, fading);
      } else {
        added.add(group);
        fading.add(group.mainLine.getElement());
      }
      if (reuseBackground && group.bgLine && background) {
        updateSubLines(group.bgLine, background, fading);
      } else if (previousBackground || background) {
        backgroundChanged = true;
        const next = background ? new ZephyrusAmllLine(this, background) : undefined;
        replaceBackground(view, group, next);
        if (next) {
          addedBackgrounds.set(group, next);
          fading.add(next.getElement());
        }
      }
      view.lyricLinesIndexes.set(group.mainLine, lineIndexes.get(main)!);
      if (background && group.bgLine)
        view.lyricLinesIndexes.set(group.bgLine, lineIndexes.get(background)!);
      view.lyricGroupIndexMap.set(group, nextGroups.length);
      view.lyricGroupElementMap.set(group.element, group);
      nextGroups.push(group);
      // Keep old line objects' word animation baselines. The newly processed
      // group boundaries still drive interludes and the active-line timeline.
      bounds.push({
        startTime: MediaTime.fromMillis(main.startTime),
        endTime: MediaTime.fromMillis(main.endTime)
      });
    }

    const timelineChanged =
      backgroundChanged ||
      incoming.length !== previous.length ||
      nextGroups.some((group, index) => group !== oldGroups[index]) ||
      incoming.some(
        (line, index) =>
          line.startTime !== previous[index]?.startTime || line.endTime !== previous[index]?.endTime
      );
    const anchor = view.scrollState.isAutoAlignSuspended
      ? oldGroups.find((group) => retained.has(group) && group.isInRenderRange(false))
      : undefined;
    const anchorY = anchor?.posY.getCurrentPosition();
    if (timelineChanged && view.scrollState.isAutoAlignSuspended) {
      const target = view.focusController.target;
      if (target.type !== 'bottom') {
        const previousFocus =
          oldGroups[target.type === 'line' ? target.index : target.anchorIndex + 1];
        const index = nextGroups.indexOf(previousFocus);
        view.focusController.target = {
          type: 'line',
          index: Math.max(0, index >= 0 ? index : anchor ? nextGroups.indexOf(anchor) : 0)
        };
      }
    }
    for (const group of oldGroups) {
      if (retained.has(group)) continue;
      view.lyricGroupElementMap.delete(group.element);
      view.lyricGroupIndexMap.delete(group);
      group.dispose();
    }
    view.currentLyricGroups = nextGroups;
    if (timelineChanged) {
      view.layoutCalculator.initHeights(nextGroups.length, view.defaultLineHeight);
      view.timelineController.setTimeBounds(bounds);
      const mediaTime = MediaTime.round(MediaTime.fromMillis(time));
      view.timelineController.sync(mediaTime, true);
      view.interludeDots.syncClock(mediaTime);
      const snapshot = view.timelineController.getSnapshot();
      for (const [index, group] of nextGroups.entries()) {
        const highlighted = snapshot.highlightedGroups.has(index);
        if (highlighted !== oldHighlighted.has(group)) {
          if (highlighted) group.mainLine.enable();
          else group.mainLine.disable();
          if (highlighted) group.bgLine?.enable();
          else group.bgLine?.disable();
        } else if (highlighted) addedBackgrounds.get(group)?.enable();
      }
      if (added.size || !retained.size)
        view.updateSpringParams(!!snapshot.activeInterlude, false, snapshot.isEndOfSong);
    }

    const layout = () => {
      this.calcLayout(LayoutReason.Resize);
      if (anchor && anchorY !== undefined) {
        const offsetBefore = view.scrollEngine.offset;
        // Restore the visible anchor when insertions or removals shift its index.
        if (Math.abs(anchor.top - anchorY) > 0.5) {
          view.scrollEngine.offset += anchor.top - anchorY;
          this.calcLayout(LayoutReason.Resize);
          view.scrollEngine.touchState.startOffset += view.scrollEngine.offset - offsetBefore;
        }
      }
      for (const group of added) {
        group.posY.queuePosition = undefined;
        group.posY.setPosition(group.top);
        group.isUiDirty = true;
      }
      this.update(0);
    };
    measureMountedGroups(view);
    layout();
    if (added.size || backgroundChanged) {
      measureMountedGroups(view);
      layout();
    }
    if (!reduceMotion) {
      for (const element of fading) {
        if (element.isConnected)
          element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
      }
    }
  }
}
