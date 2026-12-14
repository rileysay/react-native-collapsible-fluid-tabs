import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from 'react';
import { Platform } from 'react-native';
import {
  cancelAnimation,
  Easing,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { runOnUISync } from 'react-native-worklets';

import type { ContainerProps, TabsRef } from '../types';
import { clampTabIndex } from '../utils/paging';
import { scrollToMountedRef } from '../utils/scrollRef';
import type { PagerListState } from './usePagerListState';
import type { PagerMotion } from './usePagerMotion';

// Timed (non-spring) snap used for programmatic tab changes (tap / imperative
// setIndex): a base duration plus a per-page increment, so jumping across more
// pages animates a little longer instead of snapping at the same speed.
const SNAP_DURATION_BASE = 250;
const SNAP_DURATION_PER_PAGE = 50;
const SCROLL_TO_TOP_DURATION = 280;

function useMountedTabs(
  activeIndex: SharedValue<number>,
  startIndex: number,
  tabCount: number,
  preloadDistance: number
) {
  const mountAround = useCallback(
    (center: number, current: Set<number>) => {
      if (current.size === tabCount) return current;
      const start = Math.max(0, center - preloadDistance);
      const end = Math.min(tabCount - 1, center + preloadDistance);
      let next = current;
      for (let i = start; i <= end; i++) {
        if (current.has(i)) continue;
        if (next === current) next = new Set(current);
        next.add(i);
      }
      return next;
    },
    [preloadDistance, tabCount]
  );

  const [mountedTabIndices, setMountedTabIndices] = useState(() =>
    mountAround(startIndex, new Set())
  );
  const mountTabsAround = useCallback(
    (index: number) =>
      setMountedTabIndices((current) => mountAround(index, current)),
    [mountAround]
  );

  useEffect(() => {
    mountTabsAround(clampTabIndex(activeIndex.value, tabCount));
  }, [activeIndex, mountTabsAround, tabCount]);

  return { mountedTabIndices, mountTabsAround };
}

export function useTabNavigation({
  motion,
  lists,
  startIndex,
  containerRef,
  index: controlledIndex,
  onIndexChange,
  scrollToTopOnTabPress = true,
  animateTabPress = true,
  lazy = false,
  lazyPreloadDistance = 1,
}: Pick<
  ContainerProps,
  | 'index'
  | 'onIndexChange'
  | 'scrollToTopOnTabPress'
  | 'animateTabPress'
  | 'lazy'
  | 'lazyPreloadDistance'
> & {
  motion: PagerMotion;
  lists: PagerListState;
  startIndex: number;
  containerRef: Ref<TabsRef>;
}) {
  const {
    activeIndex,
    pageWidth,
    translateX,
    isPanning,
    nativePaging,
    reduceMotionSV,
  } = motion;
  const {
    syncLists,
    momentumActive,
    perPageScrollY,
    scrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    cancelScrollToTop,
    listRefs,
    listMounted,
  } = lists;
  const tabCount = listRefs.length;
  const [selectedIndex, setSelectedIndex] = useState(startIndex);
  const preloadDistance = Number.isFinite(lazyPreloadDistance)
    ? Math.max(0, Math.floor(lazyPreloadDistance))
    : 1;
  const { mountedTabIndices, mountTabsAround } = useMountedTabs(
    activeIndex,
    startIndex,
    tabCount,
    lazy ? preloadDistance : tabCount
  );

  const lastNotifiedIndex = useRef<number | undefined>(undefined);
  const handleIndexChange = useCallback(
    (index: number, notifyParent: boolean = true) => {
      // UI gestures can advance again before their RN callbacks are delivered.
      // Do not publish an obsolete selection back into the controlled index.
      if (index !== activeIndex.value) return;
      setSelectedIndex(index);
      mountTabsAround(index);
      if (notifyParent && onIndexChange) {
        lastNotifiedIndex.current = index;
        onIndexChange(index);
      }
    },
    [activeIndex, mountTabsAround, onIndexChange]
  );

  const goToIndex = useCallback(
    (index: number, animated: boolean = true, notifyParent: boolean = true) => {
      const clamped = clampTabIndex(index, tabCount);
      // Start navigation in one UI task. Separate RN-side shared-value writes
      // can interleave with a gesture or a frame from the previous animation.
      const navigate = () => {
        'worklet';
        const current = activeIndex.value;
        const distance = Math.abs(clamped - current);
        const target = -clamped * pageWidth.value;
        cancelScrollToTop();
        // A release/cancel event from an older swipe must not replace this
        // tap/imperative animation with a second spring to another target.
        isPanning.value = false;
        nativePaging.value = true;
        cancelAnimation(translateX);
        momentumActive.value = false;
        activeIndex.value = clamped;
        syncLists({ stopMomentumIndex: current });
        scrollY.value = perPageScrollY[clamped]!.value;

        if (!animated || reduceMotionSV.value) {
          translateX.value = target;
          syncLists({ excludeIndex: clamped });
          nativePaging.value = false;
        } else {
          const duration =
            SNAP_DURATION_BASE + distance * SNAP_DURATION_PER_PAGE;
          translateX.value = withTiming(
            target,
            { duration, easing: Easing.out(Easing.quad) },
            (finished) => {
              if (!finished) return;
              syncLists({ excludeIndex: clamped });
              nativePaging.value = false;
            }
          );
        }
      };
      if (Platform.OS === 'web') {
        navigate();
      } else {
        runOnUISync(navigate);
      }
      handleIndexChange(clamped, notifyParent);
    },
    [
      activeIndex,
      translateX,
      isPanning,
      nativePaging,
      pageWidth,
      syncLists,
      momentumActive,
      scrollY,
      perPageScrollY,
      handleIndexChange,
      tabCount,
      reduceMotionSV,
      cancelScrollToTop,
    ]
  );

  const scrollActiveTabToTop = useCallback(() => {
    const scrollTop = () => {
      'worklet';
      cancelScrollToTop();
      const i = clampTabIndex(activeIndex.value, tabCount);
      const ref = listRefs[i];
      const y = perPageScrollY[i];
      if (!ref || !y || !listMounted[i]?.value) return;
      scrollToMountedRef(ref, listMounted[i], y.value);
      cancelAnimation(scrollToTopOffset);
      cancelAnimation(scrollY);
      const currentY = Math.max(0, y.value);
      scrollToTopIndex.value = i;
      if (currentY <= 0 || reduceMotionSV.value) {
        scrollToTopOffset.value = 0;
        y.value = 0;
        if (activeIndex.value === i) scrollY.value = 0;
        scrollToMountedRef(ref, listMounted[i], 0);
        scrollToTopIndex.value = -1;
        return;
      }
      scrollToTopOffset.value = currentY;
      if (activeIndex.value === i) scrollY.value = currentY;
      const timing = {
        duration: SCROLL_TO_TOP_DURATION,
        easing: Easing.out(Easing.quad),
      };
      scrollToTopOffset.value = withTiming(0, timing, (finished) => {
        if (!finished || scrollToTopIndex.value !== i) return;
        y.value = 0;
        if (activeIndex.value === i) scrollY.value = 0;
        scrollToMountedRef(ref, listMounted[i], 0);
        scrollToTopIndex.value = -1;
      });
      if (activeIndex.value === i) {
        scrollY.value = withTiming(0, timing);
      }
    };
    if (Platform.OS === 'web') {
      scrollTop();
    } else {
      runOnUISync(scrollTop);
    }
  }, [
    tabCount,
    activeIndex,
    listRefs,
    listMounted,
    perPageScrollY,
    scrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    reduceMotionSV,
    cancelScrollToTop,
  ]);

  const handleTabPress = useCallback(
    (index: number) => {
      if (
        clampTabIndex(index, tabCount) ===
        clampTabIndex(activeIndex.value, tabCount)
      ) {
        if (scrollToTopOnTabPress) scrollActiveTabToTop();
        return;
      }
      goToIndex(index, animateTabPress);
    },
    [
      goToIndex,
      animateTabPress,
      scrollToTopOnTabPress,
      scrollActiveTabToTop,
      activeIndex,
      tabCount,
    ]
  );

  const previousControlledIndex = useRef(controlledIndex);
  useLayoutEffect(() => {
    const previous = previousControlledIndex.current;
    previousControlledIndex.current = controlledIndex;
    // A changed callback/config can rerun this effect without a new command.
    if (Object.is(previous, controlledIndex)) return;
    if (controlledIndex == null) {
      lastNotifiedIndex.current = undefined;
      return;
    }
    const clamped = clampTabIndex(controlledIndex, tabCount);
    const isAcknowledgement =
      previous != null && clamped === lastNotifiedIndex.current;
    lastNotifiedIndex.current = undefined;
    // React may acknowledge tab 3 after a second swipe already targets tab 4.
    // That echo must not cancel the newer gesture or its settling animation.
    if (isAcknowledgement) return;
    if (clamped !== clampTabIndex(activeIndex.value, tabCount)) {
      goToIndex(clamped, true, false);
    }
  }, [controlledIndex, tabCount, activeIndex, goToIndex, lastNotifiedIndex]);

  useImperativeHandle(
    containerRef,
    () => ({
      setIndex: (index: number, animated: boolean = true) =>
        goToIndex(index, animated),
      getIndex: () => clampTabIndex(activeIndex.value, tabCount),
    }),
    [goToIndex, activeIndex, tabCount]
  );

  return {
    handleTabPress,
    handleIndexChange,
    selectedIndex,
    mountedTabIndices,
  };
}
