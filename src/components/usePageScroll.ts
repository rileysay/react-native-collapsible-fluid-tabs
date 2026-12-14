import {
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  type SharedValue,
} from 'react-native-reanimated';

import type { InternalTabsContextValue } from '../types';
import { clampListOffset } from '../utils/scrollMetrics';
import { scrollToMountedRef } from '../utils/scrollRef';
import type { HeaderScroll } from './useHeaderScroll';

type PageScrollState = Pick<
  InternalTabsContextValue,
  | 'activeIndex'
  | 'scrollY'
  | 'momentumActive'
  | 'scrollToTopIndex'
  | 'scrollToTopOffset'
  | 'usesCustomPullSV'
  | 'listRefs'
  | 'listMounted'
  | 'listScrollMetrics'
  | 'nativeScrollY'
  | 'perPageScrollY'
> & {
  headerScroll: HeaderScroll;
  pendingScrollY: SharedValue<number | null>[];
};

/**
 * Track one page's scroll events and apply pending offsets once its list mounts.
 */
export function usePageScroll(ctx: PageScrollState, i: number) {
  const {
    activeIndex,
    scrollY,
    momentumActive,
    headerScroll,
    scrollToTopIndex,
    scrollToTopOffset,
    usesCustomPullSV,
  } = ctx;
  // Capture just this page's values so another list's layout or attachment
  // doesn't trigger this page's pending scroll reaction.
  const ref = ctx.listRefs[i]!;
  const mounted = ctx.listMounted[i]!;
  const metrics = ctx.listScrollMetrics[i]!;
  const pending = ctx.pendingScrollY[i]!;
  const nativeY = ctx.nativeScrollY[i]!;
  const pageScrollY = ctx.perPageScrollY[i]!;

  const scrollHandler = useAnimatedScrollHandler({
    onBeginDrag: (e) => {
      'worklet';
      // Track UIKit independently of pending and programmatic targets.
      nativeY.value = e.contentOffset.y;
      const fromHeader = headerScroll.index.value === i;
      const fromTabPress = scrollToTopIndex.value === i;
      if (!fromHeader && !fromTabPress) return;
      if (fromHeader) headerScroll.cancel(false);
      // The finger owns the native offset now. Stop both animated signals
      // without issuing another scroll command that could fight the drag.
      if (fromTabPress) {
        scrollToTopIndex.value = -1;
        cancelAnimation(scrollToTopOffset);
        cancelAnimation(scrollY);
      }
      pageScrollY.value = e.contentOffset.y;
      if (activeIndex.value === i) scrollY.value = e.contentOffset.y;
    },
    onScroll: (e) => {
      'worklet';
      const nextY = e.contentOffset.y;
      nativeY.value = nextY;
      if (
        pending.value !== null ||
        scrollToTopIndex.value === i ||
        headerScroll.index.value === i
      )
        return;
      pageScrollY.value = nextY;
      if (activeIndex.value === i) {
        const preserveCustomPull =
          usesCustomPullSV.value && scrollY.value < 0 && nextY <= 1;
        if (!preserveCustomPull) {
          scrollY.value = nextY;
        }
      }
    },
    onMomentumBegin: () => {
      'worklet';
      if (activeIndex.value === i) {
        momentumActive.value = true;
      }
    },
    onMomentumEnd: () => {
      'worklet';
      // A switch clears the outgoing fling. Its native end event may arrive
      // after the new page has already started a fling of its own.
      if (activeIndex.value === i) momentumActive.value = false;
    },
  });
  useAnimatedReaction(
    () => {
      'worklet';
      return {
        pendingOffset: pending.value,
        mounted: mounted.value,
        metrics: metrics.value,
      };
    },
    ({ pendingOffset, mounted: attached, metrics: size }) => {
      'worklet';
      if (
        pendingOffset === null ||
        !attached ||
        size.viewportHeight <= 0 ||
        size.contentHeight <= 0
      )
        return;
      // A lazy page cannot accept its offset until both its native view and
      // content geometry exist. Keep the header at the requested offset in
      // the meantime, then respect any explicit short-content height limit.
      const target = clampListOffset(pendingOffset, size);
      if (!scrollToMountedRef(ref, mounted, target)) return;
      pageScrollY.value = target;
      if (activeIndex.value === i) scrollY.value = target;
      pending.value = null;
    }
  );
  useAnimatedReaction(
    () => {
      'worklet';
      return scrollToTopIndex.value === i ? scrollToTopOffset.value : null;
    },
    (target) => {
      'worklet';
      if (target == null) return;
      scrollToMountedRef(ref, mounted, target);
    }
  );
  return scrollHandler;
}
