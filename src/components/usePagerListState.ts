import { useCallback, useEffect, useState } from 'react';
import Animated, {
  cancelAnimation,
  makeMutable,
  useAnimatedRef,
  useSharedValue,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';

import { getHeaderCollapseRange } from '../utils/paging';
import { scrollToMountedRef } from '../utils/scrollRef';
import {
  clampListOffset,
  INITIAL_SCROLL_METRICS,
  type ListScrollMetrics,
} from '../utils/scrollMetrics';
import { useHeaderScroll } from './useHeaderScroll';
import { usePageScroll } from './usePageScroll';

function makeMutables<T>(count: number, initial: () => T): SharedValue<T>[] {
  return Array.from({ length: count }, () => makeMutable(initial()));
}

export function usePagerListState({
  tabCount,
  activeIndex,
  headerHeight,
  minHeaderHeight,
  usesCustomPullSV,
  reduceMotionSV,
}: {
  tabCount: number;
  activeIndex: SharedValue<number>;
  headerHeight: SharedValue<number>;
  minHeaderHeight: number;
  usesCustomPullSV: SharedValue<boolean>;
  reduceMotionSV: SharedValue<boolean>;
}) {
  const scrollY = useSharedValue(0);
  const momentumActive = useSharedValue(false);
  const scrollToTopIndex = useSharedValue(-1);
  const scrollToTopOffset = useSharedValue(0);
  // Tab count is stable for the lifetime of ContainerImpl because the outer
  // Container remounts it on count changes. The arrays stay the same for that
  // lifetime, so a render doesn't rebuild the gesture worklets that hold them.
  const [pageValues] = useState(() => ({
    perPageScrollY: makeMutables(tabCount, () => 0),
    nativeScrollY: makeMutables(tabCount, () => 0),
    listMounted: makeMutables(tabCount, () => false),
    listScrollMetrics: makeMutables<ListScrollMetrics>(tabCount, () => ({
      ...INITIAL_SCROLL_METRICS,
    })),
    pendingScrollY: makeMutables<number | null>(tabCount, () => null),
  }));
  const {
    perPageScrollY,
    nativeScrollY,
    listMounted,
    listScrollMetrics,
    pendingScrollY,
  } = pageValues;
  useEffect(
    () => () => {
      // As useSharedValue does for each value it makes.
      for (const values of Object.values(pageValues)) {
        values.forEach(cancelAnimation);
      }
    },
    [pageValues]
  );
  // Animated refs can only be made by the hook, one per page. They are made
  // here rather than by each page's list because the pager's worklets scroll
  // pages that are not on screen. The count is stable as above.
  const nextListRefs: AnimatedRef<any>[] = [];
  for (let i = 0; i < tabCount; i++) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    nextListRefs.push(useAnimatedRef<Animated.FlatList<any>>());
  }
  const [listRefs] = useState(nextListRefs);

  const headerScroll = useHeaderScroll({
    activeIndex,
    listRefs,
    listMounted,
    listScrollMetrics,
    perPageScrollY,
    scrollY,
    usesCustomPullSV,
    reduceMotionSV,
  });

  // Custom adapters read scrollHandlers from useTabsContext, even before a
  // lazy list mounts. The same fixed tab count governs these hooks and refs.
  const scrollState = {
    ...pageValues,
    listRefs,
    activeIndex,
    scrollY,
    momentumActive,
    headerScroll,
    scrollToTopIndex,
    scrollToTopOffset,
    usesCustomPullSV,
  };
  const scrollHandlers = [];
  for (let i = 0; i < tabCount; i++) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    scrollHandlers.push(usePageScroll(scrollState, i));
  }

  const alignList = useCallback(
    (index: number, target: number, stopMomentum: boolean) => {
      'worklet';
      const metrics = listScrollMetrics[index]!.value;
      if (metrics.viewportHeight > 0 && metrics.contentHeight > 0) {
        target = clampListOffset(target, metrics);
      }
      const pending = pendingScrollY[index]!;
      const applied =
        pending.value === null &&
        scrollToMountedRef(
          listRefs[index],
          listMounted[index],
          target,
          stopMomentum
        );
      if (!applied) {
        pending.value = target;
      }
      // Unmounted pages still need a logical offset: navigation reads it
      // before React mounts the page and its native list becomes measurable.
      perPageScrollY[index]!.value = target;
    },
    [listRefs, listMounted, listScrollMetrics, pendingScrollY, perPageScrollY]
  );

  // Interrupt native momentum before synchronizing pages for a swipe.
  const stopActiveMomentum = useCallback(() => {
    'worklet';
    // Only the active page can own native momentum. Do not nudge idle
    // offscreen lists and run their scroll/virtualization pipeline on a swipe.
    const i = activeIndex.value;
    const ref = listRefs[i];
    const y = perPageScrollY[i];
    const metrics = listScrollMetrics[i]?.value;
    if (!ref || !y || !metrics) return;
    const currentOffset =
      scrollToTopIndex.value === i ? scrollToTopOffset.value : y.value;

    const target = clampListOffset(currentOffset, metrics);
    if (scrollToMountedRef(ref, listMounted[i], target, true)) {
      y.value = target;
      scrollY.value = target;
    }
  }, [
    activeIndex,
    listRefs,
    listMounted,
    listScrollMetrics,
    perPageScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    scrollY,
  ]);

  const cancelScrollToTop = useCallback(() => {
    'worklet';
    // Both forms of programmatic scrolling yield to navigation or a finger.
    headerScroll.cancel();
    const i = scrollToTopIndex.value;
    if (i < 0 || i >= listRefs.length) return;
    cancelAnimation(scrollToTopOffset);
    cancelAnimation(scrollY);

    const ref = listRefs[i];
    const y = perPageScrollY[i];
    const target = Math.max(0, scrollToTopOffset.value);
    if (ref && y && scrollToMountedRef(ref, listMounted[i], target)) {
      y.value = target;
      if (activeIndex.value === i) scrollY.value = target;
    }
    scrollToTopIndex.value = -1;
  }, [
    activeIndex,
    headerScroll,
    listRefs,
    listMounted,
    perPageScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    scrollY,
  ]);

  // Swipes leave the destination alone. Programmatic navigation also
  // stops the outgoing list, even if its offset is already aligned.
  const syncLists = useCallback(
    ({
      excludeIndex,
      stopMomentumIndex,
    }: {
      excludeIndex?: number;
      stopMomentumIndex?: number;
    }) => {
      'worklet';
      // Overscroll belongs to the active page only.
      const sourceY = Math.max(0, scrollY.value);
      const collapseRange = getHeaderCollapseRange(
        headerHeight.value,
        minHeaderHeight
      );
      for (let i = 0; i < perPageScrollY.length; i++) {
        if (i === excludeIndex) continue;
        const current = perPageScrollY[i]!.value;
        const target =
          sourceY < collapseRange ? sourceY : Math.max(current, collapseRange);
        const stopMomentum = i === stopMomentumIndex;
        if (stopMomentum || target !== current) {
          alignList(i, target, stopMomentum);
        }
      }
    },
    [alignList, headerHeight, minHeaderHeight, perPageScrollY, scrollY]
  );

  return {
    scrollY,
    momentumActive,
    listRefs,
    listMounted,
    listScrollMetrics,
    headerScroll,
    perPageScrollY,
    nativeScrollY,
    scrollHandlers,
    scrollToTopIndex,
    scrollToTopOffset,
    stopActiveMomentum,
    cancelScrollToTop,
    syncLists,
  };
}

export type PagerListState = ReturnType<typeof usePagerListState>;
