import {
  forwardRef,
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type Ref,
  type RefObject,
} from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  GestureDetector,
  GestureStateManager,
  InterceptingGestureDetector,
  useCompetingGestures,
  useNativeGesture,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type AnimatedRef,
  type DerivedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { runOnUISync, scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabIndexContext, TabsContext } from '../context';
import { extractTabs, type ExtractedTab } from '../utils/children';
import { PULL_HOLD_OFFSET, type RefreshTabState } from '../utils/refresh';
import {
  DEFAULT_SWIPE_ACTIVATION,
  DEFAULT_SWIPE_DIRECTION_RATIO,
  DEFAULT_SWIPE_FAIL,
  glideYieldsToScroll,
} from '../utils/gestureDirection';
import {
  RUBBER_BAND_RESISTANCE,
  clampTabIndex,
  collapseTranslateY,
  getHeaderCollapseRange,
  getHeaderScrollOffset,
  hasPageToward,
  releaseTravel,
  resolveSnapIndex,
  rubberBand,
  touchCentreShift,
  undoRubberBand,
} from '../utils/paging';
import type {
  ContainerProps,
  InternalTabsContextValue,
  PagerPan,
  SwipeAttempt,
  TabBarPosition,
  TabBarRenderProps,
  TabsRef,
} from '../types';
import { DefaultTabBar } from './DefaultTabBar';
import { NativeChromeContext } from './NativeChrome';
import {
  InitialLayoutContext,
  InitialLayoutReadyContext,
  useInitialLayout,
} from './InitialLayout';
import {
  canUseNativeHeaderScroll,
  SingleHeaderHost,
  warnIfNativeHeaderViewsMissing,
} from './SingleHeader';
import { useCustomPullGesture } from './useCustomPullGesture';
import { useDirectionalPan } from './useDirectionalPan';
import { useHeaderScroll, type HeaderScroll } from './useHeaderScroll';
import { useWebContentDrag } from './useWebContentDrag';
import { useWebWheelScroll } from './useWebWheelScroll';
import { scrollToMountedRef, stopScrollAtOffset } from '../utils/scrollRef';
import {
  INITIAL_SCROLL_METRICS,
  type ListScrollMetrics,
} from '../utils/scrollMetrics';

const DEFAULT_TAB_BAR_HEIGHT = 56;
// Whether a container asks for the single native header on iOS when the app
// does not say (see ContainerProps.nativeHeaderScroll).
const DEFAULT_NATIVE_HEADER_SCROLL = true;

// Native pager/pull handlers attach above the page row. iOS chrome lives in
// each scroll view, or once in the native host with nativeHeaderScroll;
// Android keeps the sibling overlays. Tab taps use virtual detectors under
// that root; lists host Native gestures on their scrollers.
// Web attaches the pager to the stationary viewport and leaves list scrollers
// without a Native detector so their pointer drags can reach the pager.
const IS_WEB = Platform.OS === 'web';
// Default width of the left-edge zone where the tab pan gesture refuses to
// activate, leaving room for iOS edge-swipe-back / Android gesture-nav. The
// swipeEdgeMargin prop replaces it.
const EDGE_SWIPE_MARGIN = 20;
// iOS and Android let the native ScrollView catch its own momentum, including
// touches on iOS chrome. Web still needs an explicit stop command.
const IS_ANDROID = Platform.OS === 'android';
const NEEDS_EXPLICIT_GRAB_STOP = IS_WEB;

// Android `stretch` pull-to-refresh: Android lists have no native bounce, so
// the Container drives the pull itself — a pan that only engages when the
// active list sits at its top writes negative values into scrollY (the same
// signal iOS overscroll produces), the chrome's existing stretch math rides
// down, and a custom indicator is revealed under the pinned bar. Distances
// are dp of *pull* (finger travel × resistance).
const DEFAULT_SPRING: Required<NonNullable<ContainerProps['springConfig']>> = {
  damping: 30,
  stiffness: 200,
  mass: 1,
  overshootClamping: true,
};

// The settle after a swipe, fitted to how the page was let go. The spring
// above, taking over from a fast flick with little of the way left, brakes
// hardest in the very first frame, just after the finger was still speeding
// the page up, and some flicks it stops dead at the end. A critically damped
// spring whose frequency is 2 × speed / distance left takes the page over at
// the finger's speed without braking, slows it smoothly and never passes where
// it stops. It is never softer than the spring above, so a slow release moves
// as before. It is never stiffer than MAX_SETTLE_OMEGA, which only touches
// settles over in two to four frames anyway, as a bound on a glitch in the
// reported speed.
//
// Reanimated ends a spring once its energy is a set share of what it started
// with, which for a settle across the page leaves it running, out of sight,
// for up to most of a second after the page looks still. While it runs the
// pager counts as paging. So the share is set to end it once the page is
// within SETTLE_DONE_WITHIN of where it stops, the last of that a step too
// small to see.
//
// A spring set by duration, or one that bounces, is used as given.
const MAX_SETTLE_OMEGA = 120;
const SETTLE_DONE_WITHIN = 0.1;
// How near the page it is settling on a page counts as there already: a finger
// landing on it does not stop it (see onTouchesDown), and a swipe takes it as
// one at rest (see onActivate). Stopping a page this close and letting it go
// again showed as a hitch of a point or two after each short drag that sprang
// back.
const SETTLED_WITHIN = 4;

type PagerSpring = Required<NonNullable<ContainerProps['springConfig']>>;
type SettleSpring = PagerSpring & { energyThreshold?: number };

/**
 * The spring for one settle. `distance` is how far the page has to go to where
 * it stops (target minus position) and `velocity` how fast it was let go, in
 * points per second, both along translateX.
 */
function fitSettleSpring(
  spring: PagerSpring,
  distance: number,
  velocity: number
): SettleSpring {
  'worklet';
  // springConfig's type offers neither of these, but withSpring takes both,
  // and nothing stops a caller passing them through.
  const { duration, dampingRatio } = spring as {
    duration?: number;
    dampingRatio?: number;
  };
  if (duration || dampingRatio) return spring;
  const mass = spring.mass ?? 1;
  const omega0 = Math.sqrt(spring.stiffness / mass);
  if (!(spring.damping >= 2 * omega0 * mass)) return spring;
  let fitted = spring;
  // Speed pointing away from where the page settles is dropped by Reanimated,
  // so only speed toward it is fitted to.
  if (distance * velocity > 0) {
    const omega = Math.min(
      Math.max((2 * Math.abs(velocity)) / Math.abs(distance), omega0),
      MAX_SETTLE_OMEGA
    );
    if (omega > omega0) {
      fitted = {
        ...spring,
        mass: 1,
        stiffness: omega * omega,
        // Reanimated runs any damping ratio of 1 or more with one formula, in
        // which only the frequency counts. A hair over 1 keeps rounding from
        // tipping it into the formula that bounces.
        damping: 2.002 * omega,
      };
    }
  }
  // The energy Reanimated starts from, with the same speed it is given, and
  // the energy of a page at rest SETTLE_DONE_WITHIN short of where it stops.
  // Reanimated ends the spring once what is left, in moving and in distance
  // together, is no more than that, so the page is then within that distance.
  const k = fitted.stiffness;
  const m = fitted.mass ?? 1;
  const start = 0.5 * k * distance * distance + 0.5 * m * velocity * velocity;
  if (!(start > 0)) return fitted;
  return {
    ...fitted,
    energyThreshold: Math.max(
      6e-9,
      (0.5 * k * SETTLE_DONE_WITHIN * SETTLE_DONE_WITHIN) / start
    ),
  };
}

// Timed (non-spring) snap used for programmatic tab changes (tap / imperative
// setIndex): a base duration plus a per-page increment, so jumping across more
// pages animates a little longer instead of snapping at the same speed.
const SNAP_DURATION_BASE = 250;
const SNAP_DURATION_PER_PAGE = 50;
const SCROLL_TO_TOP_DURATION = 280;
function addMountedTabs(
  mounted: Set<number>,
  centerIndex: number,
  tabCount: number,
  preloadDistance: number
) {
  const clampedCenter = Math.max(0, Math.min(centerIndex, tabCount - 1));
  const start = Math.max(0, clampedCenter - preloadDistance);
  const end = Math.min(tabCount - 1, clampedCenter + preloadDistance);

  for (let i = start; i <= end; i++) {
    mounted.add(i);
  }
}

function createMountedTabs(
  centerIndex: number,
  tabCount: number,
  preloadDistance: number
) {
  const mounted = new Set<number>();
  addMountedTabs(mounted, centerIndex, tabCount, preloadDistance);
  return mounted;
}

/** Coordinates named tab pages, a collapsing header, and an optional pinned header. */
export const Container = forwardRef<TabsRef, ContainerProps>(
  function ContainerInner({ nativeHeaderScroll, ...props }, ref) {
    const tabs = useMemo(() => extractTabs(props.children), [props.children]);
    // Off iOS, or without the native views in the app, the header is drawn
    // as it always has been.
    const singleHeader =
      (nativeHeaderScroll ?? DEFAULT_NATIVE_HEADER_SCROLL) &&
      canUseNativeHeaderScroll();
    // Only an app that sets the prop to true hears that the views are
    // missing. With the default, as in Expo Go, the container falls back
    // without a word.
    useEffect(() => {
      if (nativeHeaderScroll === true) warnIfNativeHeaderViewsMissing();
    }, [nativeHeaderScroll]);
    // Per-tab state below is built with hook loops keyed on tab count. Remount
    // the implementation whenever tab identity or order changes so React never
    // sees a different number of hooks, and offsets/refs cannot migrate to a
    // different tab after reordering or replacing tabs at the same count.
    // Moving the header into or out of the native host remounts it as well,
    // so nothing set up for the other arrangement carries over.
    return (
      <ContainerImpl
        key={
          (singleHeader ? 'native-header:' : '') +
          JSON.stringify(tabs.map((tab) => tab.key))
        }
        {...props}
        nativeHeaderScroll={singleHeader}
        tabs={tabs}
        containerRef={ref}
      />
    );
  }
);
// The name React shows for it, in the component tree and in warnings.
Container.displayName = 'Container';

interface ContainerImplProps extends Omit<
  ContainerProps,
  'nativeHeaderScroll'
> {
  tabs: ExtractedTab[];
  containerRef: Ref<TabsRef>;
  /** Whether the header is drawn once, in the native host: asked for, on
   * iOS, with the native views in the app. */
  nativeHeaderScroll: boolean;
}

function useMountedTabs({
  startIndex,
  tabCount,
  lazy,
  resolvedLazyPreloadDistance,
  activeIndex,
}: {
  startIndex: number;
  tabCount: number;
  lazy: boolean;
  resolvedLazyPreloadDistance: number;
  activeIndex: SharedValue<number>;
}) {
  const [mountedTabIndices, setMountedTabIndices] = useState(() =>
    createMountedTabs(
      startIndex,
      tabCount,
      lazy ? resolvedLazyPreloadDistance : tabCount
    )
  );

  const mountTabsAround = useCallback(
    (index: number) => {
      setMountedTabIndices((current) => {
        const next = new Set(current);
        addMountedTabs(
          next,
          index,
          tabCount,
          lazy ? resolvedLazyPreloadDistance : tabCount
        );
        return next.size === current.size ? current : next;
      });
    },
    [lazy, resolvedLazyPreloadDistance, tabCount]
  );

  useEffect(() => {
    mountTabsAround(Math.round(activeIndex.value));
  }, [activeIndex, mountTabsAround]);

  return { mountedTabIndices, mountTabsAround };
}

function usePagerListState({
  tabCount,
  activeIndex,
  scrollY,
  headerHeight,
  minHeaderHeight,
  momentumActive,
  usesCustomPullSV,
  reduceMotionSV,
}: {
  tabCount: number;
  activeIndex: SharedValue<number>;
  scrollY: SharedValue<number>;
  headerHeight: SharedValue<number>;
  minHeaderHeight: number;
  momentumActive: SharedValue<boolean>;
  usesCustomPullSV: SharedValue<boolean>;
  reduceMotionSV: SharedValue<boolean>;
}) {
  const scrollToTopIndex = useSharedValue(-1);
  const scrollToTopOffset = useSharedValue(0);
  // Tab count is stable for the lifetime of ContainerImpl because the outer
  // Container remounts it on count changes, so these hook loops keep a stable
  // shape while still giving every page its own animated ref and scroll value.
  const nextListRefs: AnimatedRef<any>[] = [];
  const nextPerPageScrollY: SharedValue<number>[] = [];
  const nextListMounted: SharedValue<boolean>[] = [];
  const nextScrollMetrics: SharedValue<ListScrollMetrics>[] = [];
  const nextPendingScrollY: SharedValue<number | null>[] = [];
  const nextNativeScrollY: SharedValue<number>[] = [];
  for (let i = 0; i < tabCount; i++) {
    /* eslint-disable react-hooks/rules-of-hooks */
    nextListRefs.push(useAnimatedRef<Animated.FlatList<any>>());
    nextPerPageScrollY.push(useSharedValue(0));
    nextNativeScrollY.push(useSharedValue(0));
    nextListMounted.push(useSharedValue(false));
    nextScrollMetrics.push(useSharedValue({ ...INITIAL_SCROLL_METRICS }));
    nextPendingScrollY.push(useSharedValue<number | null>(null));
    /* eslint-enable react-hooks/rules-of-hooks */
  }
  // Hook results are stable for this component's lifetime. Keep their array
  // identities stable too, otherwise every momentum toggle defeats the memoized
  // content boundary by passing a newly allocated perPageScrollY prop.
  const {
    listRefs,
    perPageScrollY,
    listMounted,
    listScrollMetrics,
    nativeScrollY,
    pendingScrollY,
  } = useMemo(
    () => ({
      listRefs: nextListRefs,
      perPageScrollY: nextPerPageScrollY,
      nativeScrollY: nextNativeScrollY,
      listMounted: nextListMounted,
      listScrollMetrics: nextScrollMetrics,
      pendingScrollY: nextPendingScrollY,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tabCount]
  );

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

  const scrollHandlers: any[] = [];
  for (let i = 0; i < tabCount; i++) {
    const pageScrollY = perPageScrollY[i]!;
    /* eslint-disable react-hooks/rules-of-hooks */
    scrollHandlers.push(
      useAnimatedScrollHandler({
        onBeginDrag: (e) => {
          'worklet';
          // Track UIKit independently of pending and programmatic targets.
          nativeScrollY[i]!.value = e.contentOffset.y;
          if (headerScroll.index.value === i) {
            headerScroll.cancel(false);
            pageScrollY.value = e.contentOffset.y;
            if (activeIndex.value === i) scrollY.value = e.contentOffset.y;
          }
          if (scrollToTopIndex.value !== i) return;
          // The finger owns the native offset now. Stop both animated signals
          // without issuing another scroll command that could fight the drag.
          scrollToTopIndex.value = -1;
          cancelAnimation(scrollToTopOffset);
          cancelAnimation(scrollY);
          pageScrollY.value = e.contentOffset.y;
          if (activeIndex.value === i) scrollY.value = e.contentOffset.y;
        },
        onScroll: (e) => {
          'worklet';
          // Track UIKit independently of pending and programmatic targets.
          nativeScrollY[i]!.value = e.contentOffset.y;
          if (
            pendingScrollY[i]!.value !== null ||
            scrollToTopIndex.value === i ||
            headerScroll.index.value === i
          )
            return;
          const nextY = e.contentOffset.y;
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
          // Unguarded: only one list can be flinging, and during a page swipe
          // the end event may arrive after activeIndex already changed.
          momentumActive.value = false;
        },
      })
    );
    /* eslint-enable react-hooks/rules-of-hooks */
  }

  for (let i = 0; i < tabCount; i++) {
    const ref = listRefs[i]!;
    /* eslint-disable react-hooks/rules-of-hooks */
    useAnimatedReaction(
      () => {
        'worklet';
        return {
          pendingOffset: pendingScrollY[i]!.value,
          mounted: listMounted[i]!.value,
          metrics: listScrollMetrics[i]!.value,
        };
      },
      ({ pendingOffset, mounted, metrics }) => {
        'worklet';
        if (
          pendingOffset === null ||
          !mounted ||
          metrics.viewportHeight <= 0 ||
          metrics.contentHeight <= 0
        )
          return;
        // A lazy page cannot accept its offset until both its native view and
        // content geometry exist. Keep the header at the requested offset in
        // the meantime, then respect any explicit short-content height limit.
        const target = Math.min(
          pendingOffset,
          Math.max(0, metrics.contentHeight - metrics.viewportHeight)
        );
        if (!scrollToMountedRef(ref, listMounted[i], 0, target, false)) return;
        perPageScrollY[i]!.value = target;
        if (activeIndex.value === i) scrollY.value = target;
        pendingScrollY[i]!.value = null;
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
        scrollToMountedRef(ref, listMounted[i], 0, target, false);
      }
    );
    /* eslint-enable react-hooks/rules-of-hooks */
  }

  const alignList = useCallback(
    (index: number, target: number, stopMomentum = false) => {
      'worklet';
      const metrics = listScrollMetrics[index]!.value;
      if (metrics.viewportHeight > 0 && metrics.contentHeight > 0) {
        target = Math.max(
          0,
          Math.min(
            Math.max(0, metrics.contentHeight - metrics.viewportHeight),
            target
          )
        );
      }
      const pending = pendingScrollY[index]!;
      const applied =
        pending.value === null &&
        (stopMomentum
          ? stopScrollAtOffset(listRefs[index], listMounted[index], target)
          : scrollToMountedRef(
              listRefs[index],
              listMounted[index],
              0,
              target,
              false
            ));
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
  const freezeLists = useCallback(() => {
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
    const target = Math.max(
      0,
      Math.min(
        Math.max(0, metrics.contentHeight - metrics.viewportHeight),
        currentOffset
      )
    );
    if (stopScrollAtOffset(ref, listMounted[i], target)) {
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
    if (ref && y && scrollToMountedRef(ref, listMounted[i], 0, target, false)) {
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

  const syncLists = useCallback(
    (excludeIndex: number = -1) => {
      'worklet';
      // Clamp: a negative scrollY is overscroll (custom pull / iOS bounce),
      // not a real list position — parking pages at it would leave a stuck
      // pulled-down state on arrival (the list emits no events until touched).
      const sourceY = Math.max(0, scrollY.value);
      const collapseRange = getHeaderCollapseRange(
        headerHeight.value,
        minHeaderHeight
      );
      for (let i = 0; i < listRefs.length; i++) {
        if (i === excludeIndex) continue;
        const ref = listRefs[i];
        const y = perPageScrollY[i];
        if (!ref || !y) continue;
        const target =
          sourceY < collapseRange
            ? sourceY
            : y.value < collapseRange
              ? collapseRange
              : null;
        // freezeLists/prepareForIndexChange handle momentum cancellation.
        // Alignment itself needs no native command when the offset matches.
        if (target !== null && target !== y.value) {
          alignList(i, target);
        }
      }
    },
    [
      alignList,
      headerHeight,
      minHeaderHeight,
      listRefs,
      perPageScrollY,
      scrollY,
    ]
  );

  return {
    listRefs,
    listMounted,
    listScrollMetrics,
    headerScroll,
    perPageScrollY,
    nativeScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    scrollHandlers,
    freezeLists,
    cancelScrollToTop,
    syncLists,
    alignList,
  };
}

type TakesSwipe = (swipe: SwipeAttempt) => boolean;

// For a pager that sits in no other. One array for all of them, so nothing
// set up from it is set up again for a new, equally empty one.
const NO_PAGER_PANS: PagerPan[] = [];

type PanConfig = NonNullable<Parameters<typeof usePanGesture>[0]>;

/**
 * The pans of the pagers a pager sits in, as what its own pan recognizes
 * alongside. Gesture Handler takes a gesture's handler tag from each, and
 * adds this pan's tag to the list each carries, so that much stands in for
 * the gesture. A single pager is given on its own, not as a list of one.
 */
function alongside(pans: PagerPan[]) {
  const gestures = pans.map(({ handlerTag }) => ({
    handlerTag,
    gestureRelations: { simultaneousHandlers: [] },
  }));
  return (gestures.length === 1
    ? gestures[0]
    : gestures) as unknown as PanConfig['simultaneousWith'];
}

/**
 * Which sideways swipes this pager takes when pagers are nested, one in a
 * page of another. Each pager that sees a touch asks once the touch is seen
 * to be a sideways swipe, and no more than one of them says yes.
 *
 * A pager takes a swipe when no pager in one of its own pages takes it and
 * its canSwipe, if it has one, allows it. A pager that sits in a page of
 * another takes it only when all of these hold as well:
 *
 * - The finger came down on it: `sawTouch` is true while its pan has a touch
 *   that it has not turned down (see the pan's onTouchesDown).
 * - The pager it sits in is on that page, or on its way to it, and so on
 *   outwards. This goes by where each pager is heading, not by whether it has
 *   stopped moving. A pager goes on settling for a while after it is let go,
 *   and a second swipe made in that time is meant for the page arriving.
 * - It has a tab that way, or no pager it sits in has a page that way either.
 *   So a swipe back from its first tab, or on from its last, goes to the
 *   pager around it when that one can move, and otherwise stays here, where
 *   the page stretches past its end as it does in a pager on its own.
 *
 * What a pager turns down is left to the pager it sits in, which takes it by
 * the same rule. A pager learns of the pagers in its pages as they register
 * with it, and each of those answers for the pagers in its own pages too.
 */
function usePagerHandOff({
  parentContext,
  pageIndex,
  tabCount,
  activeIndex,
  isPanning,
  swipeEnabled,
  canSwipe,
}: {
  parentContext: InternalTabsContextValue | null;
  pageIndex: number;
  tabCount: number;
  activeIndex: SharedValue<number>;
  isPanning: SharedValue<boolean>;
  swipeEnabled: boolean;
  canSwipe: ContainerProps['canSwipe'];
}) {
  // Kept as state because the worklets below are made anew from it, and the
  // pan with them. It changes when a pager in a page mounts or goes, or is
  // given a new canSwipe.
  const [nestedPagers, setNestedPagers] = useState<TakesSwipe[]>([]);
  const registerNestedPager = useCallback((takesSwipe: TakesSwipe) => {
    setNestedPagers((current) => [...current, takesSwipe]);
    return () =>
      setNestedPagers((current) =>
        current.filter((other) => other !== takesSwipe)
      );
  }, []);

  const sawTouch = useSharedValue(false);
  const parentHeadsToPage = parentContext?.headsToPage;
  const parentCanMoveToward = parentContext?.canMoveToward;

  const headsToPage = useCallback(
    (index: number) => {
      'worklet';
      return (
        activeIndex.value === index &&
        (!parentHeadsToPage || parentHeadsToPage(pageIndex))
      );
    },
    [activeIndex, parentHeadsToPage, pageIndex]
  );
  // A pager whose swipes are turned off has no page a swipe could go to.
  const canMoveToward = useCallback(
    (translationX: number) => {
      'worklet';
      return (
        (swipeEnabled &&
          hasPageToward(activeIndex.value, tabCount, translationX)) ||
        (!!parentCanMoveToward && parentCanMoveToward(translationX))
      );
    },
    [swipeEnabled, activeIndex, tabCount, parentCanMoveToward]
  );

  const nestedTakeSwipe = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      for (let i = 0; i < nestedPagers.length; i++) {
        if (nestedPagers[i]!(swipe)) return true;
      }
      return false;
    },
    [nestedPagers]
  );
  // The rest of the rule: what this pager takes of the swipes the pagers in
  // its pages leave it.
  const takesOwnSwipe = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      if (parentHeadsToPage && parentCanMoveToward) {
        if (!sawTouch.value || !parentHeadsToPage(pageIndex)) return false;
        if (
          !hasPageToward(activeIndex.value, tabCount, swipe.translationX) &&
          parentCanMoveToward(swipe.translationX)
        ) {
          return false;
        }
      }
      return !canSwipe || canSwipe(swipe);
    },
    [
      parentHeadsToPage,
      parentCanMoveToward,
      sawTouch,
      pageIndex,
      activeIndex,
      tabCount,
      canSwipe,
    ]
  );
  const takesSwipe = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      return !nestedTakeSwipe(swipe) && takesOwnSwipe(swipe);
    },
    [nestedTakeSwipe, takesOwnSwipe]
  );
  // What the pager this one sits in is told: whether the swipe is taken here
  // or further in. One already moving a swipe has taken it, whatever the rule
  // makes of the touch by the time the outer pager comes to ask.
  const takesSwipeWithin = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      return isPanning.value || nestedTakeSwipe(swipe) || takesOwnSwipe(swipe);
    },
    [isPanning, nestedTakeSwipe, takesOwnSwipe]
  );
  const registerWithParent = parentContext?.registerNestedPager;
  useLayoutEffect(
    () => registerWithParent?.(takesSwipeWithin),
    [registerWithParent, takesSwipeWithin]
  );

  return {
    sawTouch,
    takesSwipe,
    takesSwipeWithin,
    registerNestedPager,
    headsToPage,
    canMoveToward,
  };
}

function usePagerGestures({
  swipeEnabled,
  swipeActivationDistance,
  swipeFailDistance,
  swipeDirectionRatio,
  headerScrollEnabled,
  headerScroll,
  pagerPanHitSlop,
  swipeGestureTopInset,
  topTabBarHeight,
  headerHeight,
  minHeaderHeight,
  scrollToTopIndex,
  scrollToTopOffset,
  pullDownBehavior,
  pinnedTotal,
  spring,
  tabCount,
  activeIndex,
  momentumActive,
  grabCatch,
  listRefs,
  listMounted,
  perPageScrollY,
  isPanning,
  nativePaging,
  startX,
  translateX,
  pageWidth,
  reduceMotionSV,
  freezeLists,
  cancelScrollToTop,
  syncLists,
  scrollY,
  handleIndexChange,
  usesCustomPullSV,
  isPulling,
  refreshingHold,
  refreshStates,
  triggerActiveRefresh,
  sawTouch,
  takesSwipe,
  takesSwipeWithin,
  ancestorPans,
  nativeHeaderScroll,
}: {
  swipeEnabled: boolean;
  swipeActivationDistance: number;
  swipeFailDistance: number;
  swipeDirectionRatio: number;
  headerScrollEnabled: boolean;
  headerScroll: HeaderScroll;
  pagerPanHitSlop: { left?: number; top?: number; bottom?: number };
  swipeGestureTopInset: ContainerProps['swipeGestureTopInset'];
  topTabBarHeight: number;
  headerHeight: SharedValue<number>;
  minHeaderHeight: number;
  scrollToTopIndex: SharedValue<number>;
  scrollToTopOffset: SharedValue<number>;
  pullDownBehavior: ContainerProps['pullDownBehavior'];
  pinnedTotal: number;
  spring: Required<NonNullable<ContainerProps['springConfig']>>;
  tabCount: number;
  activeIndex: SharedValue<number>;
  momentumActive: SharedValue<boolean>;
  grabCatch: SharedValue<boolean>;
  listRefs: AnimatedRef<any>[];
  listMounted: SharedValue<boolean>[];
  perPageScrollY: SharedValue<number>[];
  isPanning: SharedValue<boolean>;
  nativePaging: SharedValue<boolean>;
  startX: SharedValue<number>;
  translateX: SharedValue<number>;
  pageWidth: SharedValue<number>;
  reduceMotionSV: SharedValue<boolean>;
  freezeLists: () => void;
  cancelScrollToTop: () => void;
  syncLists: (excludeIndex?: number) => void;
  scrollY: SharedValue<number>;
  handleIndexChange: (index: number, notifyParent?: boolean) => void;
  usesCustomPullSV: SharedValue<boolean>;
  isPulling: SharedValue<boolean>;
  refreshingHold: SharedValue<boolean>;
  refreshStates: SharedValue<RefreshTabState[]>;
  triggerActiveRefresh: (index: number) => void;
  sawTouch: SharedValue<boolean>;
  takesSwipe: TakesSwipe;
  takesSwipeWithin: TakesSwipe;
  ancestorPans: PagerPan[];
  nativeHeaderScroll: boolean;
}) {
  const directionConfig = useMemo(
    () => ({
      horizontalDistance: Number.isFinite(swipeActivationDistance)
        ? Math.max(0, swipeActivationDistance)
        : DEFAULT_SWIPE_ACTIVATION,
      verticalDistance: Number.isFinite(swipeFailDistance)
        ? Math.max(0, swipeFailDistance)
        : DEFAULT_SWIPE_FAIL,
      ratio: Number.isFinite(swipeDirectionRatio)
        ? Math.max(1, swipeDirectionRatio)
        : DEFAULT_SWIPE_DIRECTION_RATIO,
    }),
    [swipeActivationDistance, swipeFailDistance, swipeDirectionRatio]
  );
  // Whether a pager this one sits in, at any depth, is moving a swipe.
  const ancestorPanning = useCallback(() => {
    'worklet';
    for (let i = 0; i < ancestorPans.length; i++) {
      if (ancestorPans[i]!.panning.value) return true;
    }
    return false;
  }, [ancestorPans]);
  // Asked once a touch is seen to be a sideways swipe: whether it is this
  // pager's, or one for another pager (see usePagerHandOff). A list of this
  // pager's that was still gliding when the finger came down stops where it
  // is for a swipe left to another pager, as it does when this pager takes
  // the swipe itself. A pager in a page of another recognizes alongside it
  // (see simultaneousWith below), so while that pager is already moving a
  // swipe, as when a second finger lands, this one takes no swipe of its own.
  const canPage = useCallback(
    (_dy: number, dx: number, touchStartX: number) => {
      'worklet';
      if (ancestorPanning()) return false;
      if (takesSwipe({ translationX: dx, startX: touchStartX })) return true;
      if (grabCatch.value) {
        grabCatch.value = false;
        freezeLists();
      }
      return false;
    },
    [ancestorPanning, takesSwipe, grabCatch, freezeLists]
  );
  // True while a page that was still settling is stopped under a finger that
  // has not swiped it yet (see onTouchesDown). releaseHeldPage lets it go on
  // to the page it was going to: when the touch is turned down, as a tap, a
  // scroll, or a swipe for another pager, and when the touch ends. From a
  // standstill, so with the spring as given, ended as fitSettleSpring ends
  // it. Something else may have put the page in place meanwhile, a tab press
  // or a new width, and then there is nothing to do.
  const heldPage = useSharedValue(false);
  const releaseHeldPage = useCallback(() => {
    'worklet';
    if (!heldPage.value) return;
    heldPage.value = false;
    if (isPanning.value || !nativePaging.value) return;
    const index = activeIndex.value;
    const target = -index * pageWidth.value;
    if (reduceMotionSV.value) {
      translateX.value = target;
      syncLists(index);
      nativePaging.value = false;
      return;
    }
    translateX.value = withSpring(
      target,
      fitSettleSpring(spring, target - translateX.value, 0),
      (finished) => {
        if (!finished) return;
        // As a tab press does when its slide ends, which this may have replaced.
        syncLists(index);
        nativePaging.value = false;
      }
    );
  }, [
    heldPage,
    isPanning,
    nativePaging,
    activeIndex,
    pageWidth,
    reduceMotionSV,
    translateX,
    spring,
    syncLists,
  ]);
  // A touch that landed on one of this pager's lists while it was still
  // gliding is left to the list much sooner than one on a list at rest (see
  // glideYieldsToScroll). The list waits for this pager to turn the touch
  // down, and it stopped gliding the moment the finger came down, so until
  // then it sits still under a finger that is already scrolling it. grabCatch
  // is set at touch-down for such a touch; momentumActive is cleared there,
  // so it cannot be asked here.
  //
  // In a pager inside a page of another pager, the list waits for that pager
  // too, and for any that one sits in (see requireToFail below). Those have
  // no list of their own gliding there, so they would hold the touch for the
  // usual 10 to 20 points, and the list would sit still for those as well. So
  // the touch is turned down for them here too, but only where that cannot
  // cost them a swipe: when the touch is clearly up or down so far (ratio),
  // or when, from where it came down, a sideways swipe either way would be
  // taken here or further in (takesSwipeWithin), so none of them could have
  // one. A touch that only leans up or down may still turn into a swipe for
  // one of them, so they go on judging it by their own rule. Nor is it turned
  // down while one of them is already moving a swipe, which would undo it.
  const yieldToGlide = useCallback(
    (dx: number, dy: number, touchStartX: number) => {
      'worklet';
      if (!grabCatch.value || !glideYieldsToScroll(dx, dy, directionConfig)) {
        return false;
      }
      if (
        ancestorPans.length > 0 &&
        !ancestorPanning() &&
        (Math.abs(dy) >= Math.abs(dx) * directionConfig.ratio ||
          (takesSwipeWithin({ translationX: 1, startX: touchStartX }) &&
            takesSwipeWithin({ translationX: -1, startX: touchStartX })))
      ) {
        for (let i = 0; i < ancestorPans.length; i++) {
          GestureStateManager.fail(ancestorPans[i]!.handlerTag);
        }
      }
      return true;
    },
    [
      grabCatch,
      directionConfig,
      ancestorPans,
      ancestorPanning,
      takesSwipeWithin,
    ]
  );
  // A touch this pager turns down is no longer one it saw come down, as far
  // as the pager it sits in is told (see usePagerHandOff).
  const turnTouchDown = useCallback(() => {
    'worklet';
    sawTouch.value = false;
    releaseHeldPage();
  }, [sawTouch, releaseHeldPage]);
  const pagerDirection = useDirectionalPan(
    'horizontal',
    directionConfig,
    canPage,
    turnTouchDown,
    yieldToGlide
  );
  const containsHeaderTouch = useCallback(
    (y: number) => {
      'worklet';
      const offset = getHeaderScrollOffset(
        activeIndex.value,
        tabCount,
        perPageScrollY,
        scrollY,
        scrollToTopIndex.value,
        scrollToTopOffset.value
      );
      const bottom =
        pinnedTotal +
        topTabBarHeight +
        headerHeight.value +
        collapseTranslateY(
          offset,
          headerHeight.value,
          pullDownBehavior === 'stretch',
          minHeaderHeight
        );
      const top =
        Platform.OS === 'ios' && pullDownBehavior === 'stretch'
          ? 0
          : pinnedTotal;
      return y >= top && y < bottom;
    },
    [
      activeIndex,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex,
      scrollToTopOffset,
      pinnedTotal,
      topTabBarHeight,
      headerHeight,
      pullDownBehavior,
      minHeaderHeight,
    ]
  );

  // Whether the swipe caught a page that was still moving (see onActivate),
  // and which page it was springing back to, if it was caught past the first
  // or last page, -1 otherwise. Then where on the screen the finger came down,
  // where it was when the swipe took hold, where it was last, and how many
  // fingers were down then (see onUpdate).
  const caughtPage = useSharedValue(false);
  const catchEdge = useSharedValue(-1);
  const fingerDownX = useSharedValue(0);
  const fingerAnchorX = useSharedValue(0);
  const lastFingerX = useSharedValue(0);
  const fingerPointers = useSharedValue(1);
  // Memoize the hook input so unrelated React renders do not re-register its
  // native configuration and callbacks. Threshold changes still update it.
  const pagerPanGesture = usePanGesture(
    useMemo<NonNullable<Parameters<typeof usePanGesture>[0]>>(
      () => ({
        enabled: swipeEnabled,
        testID: 'fluid-tabs-pager',
        manualActivation: true,
        // A pager in a page of another recognizes alongside it, and alongside
        // any that one sits in. All of them see every touch, and the rule
        // they share (see usePagerHandOff) makes sure only one of them takes
        // a swipe. Left to iOS to keep apart, the outer pager lost swipes that
        // started on a Gesture Handler button: when the inner pager turned
        // such a touch down first, the outer one got nothing more of it, and
        // when it took hold first, it did not move until the finger lifted.
        // Gesture Handler makes the relation hold both ways, so it is only
        // given here. An outer pager is named by its handler tag, which stays
        // the same; its gesture object is new whenever its context is.
        ...(ancestorPans.length > 0
          ? { simultaneousWith: alongside(ancestorPans) }
          : null),
        ...pagerDirection,
        hitSlop: pagerPanHitSlop,
        onTouchesDown: (e) => {
          'worklet';
          headerScroll.cancel(true, true);
          if (swipeGestureTopInset === 'auto' && !isPanning.value) {
            // Qualify the start against the visible chrome on UI. A static hitSlop
            // based on expanded height wrongly excludes list content after collapse.
            const touch = e.allTouches[0];
            const offset = getHeaderScrollOffset(
              activeIndex.value,
              tabCount,
              perPageScrollY,
              scrollY,
              scrollToTopIndex.value,
              scrollToTopOffset.value
            );
            const chromeBottom =
              pinnedTotal +
              topTabBarHeight +
              headerHeight.value +
              collapseTranslateY(
                offset,
                headerHeight.value,
                pullDownBehavior === 'stretch',
                minHeaderHeight
              );
            if (touch && touch.y < chromeBottom) {
              sawTouch.value = false;
              GestureStateManager.fail(e.handlerTag);
              return;
            }
          }
          if (e.allTouches.length === 1 && !isPanning.value) {
            // The finger came down on this pager, which a pager in a page of
            // another goes by (see usePagerHandOff). A touch on its header or
            // tab bar was turned down above, and is left to the outer pager.
            sawTouch.value = true;
            // Where the finger came down, for how far it has moved when it lets
            // go (see onDeactivate).
            fingerDownX.value = e.allTouches[0]!.absoluteX;
            // A page still settling stops where it is the moment a finger lands
            // on it, as a native pager's does. Left to carry on under the
            // finger until the swipe took hold, a second swipe made before the
            // first had settled saw the page finish the first one's move, or
            // its spring back, and only then follow. Still settling means
            // visibly away from where it is going (SETTLED_WITHIN), as in
            // onActivate. releaseHeldPage lets it go on if the touch is not a
            // swipe after all.
            if (
              nativePaging.value &&
              Math.abs(translateX.value + activeIndex.value * pageWidth.value) >
                SETTLED_WITHIN
            ) {
              cancelAnimation(translateX);
              heldPage.value = true;
            }
          }
          // A finger landing mid-swipe moves the middle of the fingers that are
          // down, which the page follows (see onUpdate), by more than any finger
          // moved. That jump is left out here, as it happens; onTouchesUp does
          // the same for a finger lifting.
          if (isPanning.value && e.allTouches.length !== fingerPointers.value) {
            const shift = touchCentreShift(
              e.allTouches,
              e.changedTouches,
              true
            );
            fingerAnchorX.value += shift;
            fingerDownX.value += shift;
            lastFingerX.value += shift;
            fingerPointers.value = e.allTouches.length;
          }
          pagerDirection.onTouchesDown(e);
          if (!momentumActive.value) return;
          grabCatch.value = true;
          momentumActive.value = false;
          if (NEEDS_EXPLICIT_GRAB_STOP) {
            const i = clampTabIndex(activeIndex.value, tabCount);
            const ref = listRefs[i];
            const y = perPageScrollY[i];
            if (ref && y && y.value > 0) {
              stopScrollAtOffset(ref, listMounted[i], y.value);
            }
          }
        },
        onTouchesUp: (e) => {
          'worklet';
          pagerDirection.onTouchesUp(e);
          // A finger lifting mid-swipe while another stays down, as for one
          // landing (see onTouchesDown). The pan itself reports nothing for it
          // until a finger still down moves.
          const pointers = e.allTouches.length - e.changedTouches.length;
          if (
            isPanning.value &&
            pointers > 0 &&
            pointers !== fingerPointers.value
          ) {
            const shift = touchCentreShift(
              e.allTouches,
              e.changedTouches,
              false
            );
            fingerAnchorX.value += shift;
            fingerDownX.value += shift;
            lastFingerX.value += shift;
            fingerPointers.value = pointers;
          }
        },
        onActivate: (e) => {
          'worklet';
          // The page carries on from where it is, whether it was at rest or
          // still moving, and from here on moves exactly as far as the finger
          // does on the screen (see onUpdate). It trails the finger by the 15
          // or so points the finger moved before the swipe took hold, as an
          // iOS scroll view does. The gesture's own travel cannot be used for
          // that on iPhone: it counts from about 10 points into the touch, so
          // it reads 5 or so as the swipe takes hold, and then starts again
          // from 0. Taken as the finger's travel, that puts the page 5 points
          // the wrong way as each swipe takes hold.
          //
          // Moving means visibly away from where it is settling
          // (SETTLED_WITHIN), not just that its spring has yet to end. A page
          // caught past the first or last page, springing back, is drawn
          // rubber-banded while onUpdate bands what it works out, so it is
          // unbanded first, or it would jump there too.
          const w = pageWidth.value;
          const minX = -(tabCount - 1) * w;
          const x = translateX.value;
          const caught =
            nativePaging.value &&
            Math.abs(x + activeIndex.value * w) > SETTLED_WITHIN;
          const unbanded = undoRubberBand(x, minX, 0);
          caughtPage.value = caught;
          catchEdge.value = !caught
            ? -1
            : x > 0
              ? 0
              : x < minX
                ? tabCount - 1
                : -1;
          fingerAnchorX.value = e.absoluteX;
          lastFingerX.value = e.absoluteX;
          fingerPointers.value = e.numberOfPointers;
          // A page stopped under the finger (see onTouchesDown) is now the swipe's.
          heldPage.value = false;
          isPanning.value = true;
          nativePaging.value = true;
          cancelAnimation(translateX);
          startX.value = unbanded;
          cancelScrollToTop();
          // Paging dismisses the custom pull's visible hold while its data request
          // continues. The pull hook also invalidates a hold on index changes.
          // On iOS a negative scrollY belongs to native overscroll.
          if (usesCustomPullSV.value) {
            isPulling.value = false;
            refreshingHold.value = false;
            if (scrollY.value < 0) {
              cancelAnimation(scrollY);
              scrollY.value = 0;
            }
          }
          // Touch-down saves caught momentum before clearing its active flag.
          // Programmatic scrolling was already cancelled above; an idle pager
          // must not force the iOS stop command's one-point vertical nudge.
          if (grabCatch.value || momentumActive.value) freezeLists();
          syncLists(activeIndex.value);
        },
        onUpdate: (e) => {
          'worklet';
          if (!isPanning.value) return;
          const w = pageWidth.value;
          // The page moves as far as the finger has on the screen since the
          // swipe took hold (see onActivate). The point given is the middle of
          // the fingers that are down, which jumps when another lands or one
          // lifts. onTouchesDown and onTouchesUp leave that jump out as it
          // happens; should a move with a new number of fingers come first, it
          // is left out here instead, with that move.
          const fingerX = e.absoluteX;
          if (e.numberOfPointers !== fingerPointers.value) {
            const jump = fingerX - lastFingerX.value;
            fingerPointers.value = e.numberOfPointers;
            fingerAnchorX.value += jump;
            fingerDownX.value += jump;
          }
          lastFingerX.value = fingerX;
          const raw = startX.value + fingerX - fingerAnchorX.value;
          translateX.value = rubberBand(raw, -(tabCount - 1) * w, 0);
        },
        onDeactivate: (e) => {
          'worklet';
          if (!isPanning.value) return;
          const w = pageWidth.value;
          const velocity = e.canceled ? 0 : e.velocityX;
          const prevIndex = activeIndex.value;
          // A page that was at rest is judged by how far the finger has moved
          // on the screen since it came down (see onUpdate). One caught while
          // it was still moving is judged by where it is drawn (see
          // releaseTravel), so how far over it already was when caught counts;
          // the finger's travel since the catch only says which way it was
          // pushed. One caught past the first or last page, springing back, is
          // judged by where it is drawn against that page: it only follows the
          // finger at RUBBER_BAND_RESISTANCE until it is back, so the finger's
          // travel would send it on to the next page while it is still drawn
          // past the edge.
          const edge = catchEdge.value;
          const fingerTravel =
            lastFingerX.value -
            (caughtPage.value ? fingerAnchorX.value : fingerDownX.value);
          const nextIndex =
            edge >= 0
              ? resolveSnapIndex(
                  edge,
                  translateX.value + edge * w,
                  velocity,
                  w,
                  tabCount,
                  e.canceled
                )
              : resolveSnapIndex(
                  prevIndex,
                  releaseTravel(
                    caughtPage.value,
                    fingerTravel,
                    translateX.value + prevIndex * w
                  ),
                  velocity,
                  w,
                  tabCount,
                  e.canceled
                );
          activeIndex.value = nextIndex;

          const target = -nextIndex * w;
          const minX = -(tabCount - 1) * w;
          // The speed the page itself was moving at. Past the first or last
          // page it follows the finger at only RUBBER_BAND_RESISTANCE of its
          // speed, so it is let go at that share. Let go there at no speed at
          // all, a flick back inward stopped dead and crept back. Speed
          // pointing away from where the page settles is dropped by Reanimated
          // itself.
          const pastEdge = translateX.value > 0 || translateX.value < minX;
          const pageVelocity = pastEdge
            ? velocity * RUBBER_BAND_RESISTANCE
            : velocity;
          if (reduceMotionSV.value) {
            translateX.value = target;
            nativePaging.value = false;
          } else {
            nativePaging.value = true;
            translateX.value = withSpring(
              target,
              {
                ...fitSettleSpring(
                  spring,
                  target - translateX.value,
                  pageVelocity
                ),
                velocity: pageVelocity,
              },
              (finished) => {
                if (finished) nativePaging.value = false;
              }
            );
          }
          syncLists(nextIndex);
          const landedY = perPageScrollY[nextIndex];
          if (landedY) scrollY.value = landedY.value;
          if (nextIndex !== prevIndex) {
            scheduleOnRN(handleIndexChange, nextIndex);
          }
        },
        onFinalize: () => {
          'worklet';
          isPanning.value = false;
          grabCatch.value = false;
          sawTouch.value = false;
          // A page stopped under a finger that never swiped it goes on
          // settling, however the touch ended. It has usually been let go
          // already, when the touch was turned down.
          releaseHeldPage();
        },
      }),
      [
        swipeEnabled,
        pagerDirection,
        headerScroll,
        pagerPanHitSlop,
        swipeGestureTopInset,
        isPanning,
        nativePaging,
        activeIndex,
        tabCount,
        perPageScrollY,
        scrollY,
        scrollToTopIndex,
        scrollToTopOffset,
        pinnedTotal,
        topTabBarHeight,
        headerHeight,
        pullDownBehavior,
        minHeaderHeight,
        momentumActive,
        grabCatch,
        listRefs,
        listMounted,
        translateX,
        startX,
        cancelScrollToTop,
        usesCustomPullSV,
        isPulling,
        refreshingHold,
        freezeLists,
        syncLists,
        pageWidth,
        reduceMotionSV,
        spring,
        handleIndexChange,
        heldPage,
        releaseHeldPage,
        ancestorPans,
        sawTouch,
        catchEdge,
        caughtPage,
        fingerAnchorX,
        fingerDownX,
        fingerPointers,
        lastFingerX,
      ]
    )
  );
  const panGestureWaitRef = useMemo(
    () => ({ handlerTag: pagerPanGesture.handlerTag }),
    [pagerPanGesture.handlerTag]
  );
  const nativeListConfig = useMemo(
    () => ({
      // In a pager inside a page of another pager, a list waits for every
      // one of those pagers to turn the touch down, as an outer pager's own
      // lists wait for it. Otherwise a list still gliding takes the touch at
      // once, and the outer pager never gets it.
      requireToFail:
        ancestorPans.length > 0
          ? ([
              panGestureWaitRef,
              ...ancestorPans.map(({ handlerTag }) => ({ handlerTag })),
            ] as unknown as typeof pagerPanGesture)
          : (panGestureWaitRef as unknown as typeof pagerPanGesture),
      onTouchesDown: () => {
        'worklet';
        headerScroll.cancel(true, true);
      },
    }),
    // By the outer pagers' handler tags, which stay the same, not by their
    // gesture objects, which are new whenever their contexts are rebuilt.
    [panGestureWaitRef, ancestorPans, headerScroll]
  );

  // A host Native gesture brings each scroll view into RNGH arbitration.
  // requireToFail gives the pager first chance to recognize horizontal intent;
  // a vertical failure releases the list. disallowInterruption would also
  // cancel competing taps/pulls, so it is deliberately left off.
  // Android's gesture-aware RefreshControl blocks this list gesture through
  // useAutoRefreshControl. Host attachment is the tested adapter arrangement,
  // not a claim that virtual Native gestures never work in RNGH 3.
  // tabCount is stable for this component's lifetime.
  const nativeListGestures: ReturnType<typeof useNativeGesture>[] = [];
  for (let i = 0; i < tabCount; i++) {
    /* eslint-disable react-hooks/rules-of-hooks */
    nativeListGestures.push(useNativeGesture(nativeListConfig));
    /* eslint-enable react-hooks/rules-of-hooks */
  }
  // Native handler tags and their wait relation stay fixed until remount.
  const listNativeGestures = useMemo(
    () => nativeListGestures,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tabCount]
  );
  // With nativeHeaderScroll, the native host takes the active list's pan onto
  // itself, and Gesture Handler then looks that pan up by the Native gesture
  // on the host, not the list's. So the host's gesture is set up as the
  // lists' are, and kept the same way.
  const nativeHostGesture = useNativeGesture(nativeListConfig);
  const hostNativeGesture = useMemo(
    () => nativeHostGesture,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  // The pull goes alongside a list's pan, wherever that pan is looked up.
  const pullAlongside = useMemo(
    () =>
      nativeHeaderScroll
        ? [...listNativeGestures, hostNativeGesture]
        : listNativeGestures,
    [nativeHeaderScroll, listNativeGestures, hostNativeGesture]
  );

  const customPullPan = useCustomPullGesture({
    nativeHeaderPull: Platform.OS === 'ios' && pullDownBehavior === 'stretch',
    directionConfig,
    headerScroll,
    // On iOS a drag on the chrome is already the list's own: the chrome is in
    // its scroll view, or the native host hands the drag to it.
    headerScrollEnabled: headerScrollEnabled && Platform.OS !== 'ios',
    containsHeaderTouch,
    usesCustomPullSV,
    activeIndex,
    tabCount,
    perPageScrollY,
    scrollY,
    isPanning,
    isPulling,
    refreshingHold,
    refreshStates,
    pinnedTotal,
    nativeListGestures: pullAlongside,
    cancelScrollToTop,
    triggerActiveRefresh,
  });

  const webContentPan = useWebContentDrag({
    directionConfig,
    activeIndex,
    listRefs,
    headerScroll,
    cancelScrollToTop,
  });

  // Both pans wait for the same direction rule before manual activation. The
  // vertical pan scrolls chrome touches or pulls at the top on Android; the
  // competing relation enforces ownership after the direction decision.
  const combinedPagerGestures = useCompetingGestures(
    pagerPanGesture,
    webContentPan ?? customPullPan
  );

  return {
    listNativeGestures,
    hostNativeGesture,
    pagerPanGesture,
    // Web content gets a mouse-only vertical pan; touch keeps browser pan-y.
    // Chrome has its own vertical gesture instance, attached separately.
    pagerGestures: combinedPagerGestures,
    // The real gesture object (relations like simultaneousWith need its
    // gestureRelations — a bare { handlerTag } ref crashes RNGH's relation
    // merging). Its identity changes per render, but relations resolve by
    // handlerTag, which is stable for the component's lifetime, so holding
    // an older instance (e.g. via the context memo) is fine.
    pullPanGesture: customPullPan,
  };
}

interface ContainerContentProps {
  tabs: ExtractedTab[];
  renderHeader: ContainerProps['renderHeader'];
  renderPinnedHeader: ContainerProps['renderPinnedHeader'];
  renderTabBar: ContainerProps['renderTabBar'];
  containerStyle: ContainerProps['containerStyle'];
  pinnedHeaderHeight: ContainerProps['pinnedHeaderHeight'];
  pinnedTotal: number;
  resolvedPinnedHeaderHeight: number;
  tabBarHeight: number;
  tabBarPosition: TabBarPosition;
  topTabBarHeight: number;
  outerBottomBarsHeight: number;
  topInset: number;
  bottomInset: number;
  minHeaderHeight: number;
  scrollY: SharedValue<number>;
  perPageScrollY: SharedValue<number>[];
  scrollToTopIndex: SharedValue<number>;
  scrollToTopOffset: SharedValue<number>;
  headerHeight: SharedValue<number>;
  activeIndex: SharedValue<number>;
  selectedIndex: number;
  pagerOffset: DerivedValue<number>;
  pillWidth: SharedValue<number>;
  pullDownBehavior: ContainerProps['pullDownBehavior'];
  onTabPress: (index: number) => void;
  onWebScrollStart: (index: number) => void;
  webScrollRef: Ref<ComponentRef<typeof View>> | undefined;
  onContainerLayout: (width: number, height: number) => void;
  onPinnedHeaderHeight: (height: number) => void;
  onHeaderHeight: (height: number) => void;
  collapsibleHeaderStyle: any;
  pullIndicatorStyle: any;
  pagerGestures: any;
  verticalGesture: any;
  layoutWidth: number;
  tabCount: number;
  pagerStyle: any;
  pagerTranslateX: SharedValue<number>;
  nativePaging: SharedValue<boolean>;
  nativeHeaderScroll: boolean;
  lazy: boolean;
  mountedTabIndices: Set<number>;
}

function ContainerContentBase({
  tabs,
  renderHeader,
  renderPinnedHeader,
  renderTabBar,
  containerStyle,
  pinnedHeaderHeight,
  pinnedTotal,
  resolvedPinnedHeaderHeight,
  tabBarHeight,
  tabBarPosition,
  topTabBarHeight,
  outerBottomBarsHeight,
  topInset,
  bottomInset,
  minHeaderHeight,
  scrollY,
  perPageScrollY,
  scrollToTopIndex,
  scrollToTopOffset,
  headerHeight,
  activeIndex,
  selectedIndex,
  pagerOffset,
  pillWidth,
  pullDownBehavior,
  onTabPress,
  onWebScrollStart,
  webScrollRef,
  onContainerLayout,
  onPinnedHeaderHeight,
  onHeaderHeight,
  collapsibleHeaderStyle,
  pullIndicatorStyle,
  pagerGestures,
  verticalGesture,
  layoutWidth,
  tabCount,
  pagerStyle,
  pagerTranslateX,
  nativePaging,
  nativeHeaderScroll,
  lazy,
  mountedTabIndices,
}: ContainerContentProps) {
  const {
    ready: initialLayoutReady,
    recordHeader,
    recordPinned,
    recordViewport,
    spacers: initialLayoutSpacers,
  } = useInitialLayout({
    hasHeader: !!renderHeader,
    hasPinnedHeader: !!renderPinnedHeader,
    pinnedHeaderHeight,
    topInset,
    tabBarHeight: topTabBarHeight,
    initialIndex: selectedIndex,
  });
  const tabBarProps: TabBarRenderProps = {
    tabs: tabs.map((t) => t.config),
    scrollY,
    perPageScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    tabCount,
    headerHeight,
    activeIndex,
    pagerOffset,
    pillWidth,
    pinnedHeaderHeight: resolvedPinnedHeaderHeight,
    tabBarHeight,
    tabBarPosition,
    topInset,
    bottomInset,
    minHeaderHeight,
    pullDownBehavior: pullDownBehavior ?? 'static',
    onTabPress,
  };

  const tabBarNode = renderTabBar ? (
    renderTabBar(tabBarProps)
  ) : (
    <DefaultTabBar {...tabBarProps} />
  );
  // At the top the bar is part of the chrome that collapses, which iOS draws
  // in every page's own scroll view, or once in the native host with
  // nativeHeaderScroll. At the bottom it is drawn once, over the bottom edge
  // of the pages, and is no part of that.
  const tabBarAtBottom = tabBarPosition === 'bottom';

  const chrome = (
    <>
      {renderPinnedHeader ? (
        <View
          style={[
            styles.pinnedHeader,
            pinnedHeaderHeight != null ? { height: pinnedTotal } : null,
          ]}
          pointerEvents="box-none"
          onLayout={
            pinnedHeaderHeight == null
              ? (e) => {
                  if (e.nativeEvent.layout.width > 0) {
                    onPinnedHeaderHeight(e.nativeEvent.layout.height);
                    recordPinned(e.nativeEvent.layout.height);
                  }
                }
              : undefined
          }
        >
          {renderPinnedHeader({
            scrollY,
            headerHeight,
            topInset,
            pinnedHeaderHeight: resolvedPinnedHeaderHeight,
          })}
        </View>
      ) : null}

      {renderHeader ? (
        <Animated.View
          style={[
            styles.collapsibleHeader,
            { top: pinnedTotal },
            collapsibleHeaderStyle,
          ]}
          pointerEvents="box-none"
          onLayout={(e) => {
            if (e.nativeEvent.layout.width > 0) {
              onHeaderHeight(e.nativeEvent.layout.height);
              recordHeader(e.nativeEvent.layout.height);
            }
          }}
        >
          {renderHeader({
            scrollY,
            headerHeight,
            topInset,
            pinnedHeaderHeight: resolvedPinnedHeaderHeight,
          })}
        </Animated.View>
      ) : null}

      {IS_ANDROID && pullDownBehavior === 'stretch' ? (
        <Animated.View
          style={[
            styles.pullIndicator,
            { top: pinnedTotal + 12 },
            pullIndicatorStyle,
          ]}
          pointerEvents="none"
        >
          <ActivityIndicator size="small" />
        </Animated.View>
      ) : null}

      {tabBarAtBottom ? null : (
        <View style={styles.tabBarSlot} pointerEvents="box-none">
          {tabBarNode}
        </View>
      )}
    </>
  );

  const pagerRow = (
    <Animated.View
      style={[styles.pager, { width: layoutWidth * tabCount }, pagerStyle]}
    >
      {tabs.map((tab, index) => {
        const shouldRender = !lazy || mountedTabIndices.has(index);

        return (
          <View
            key={tab.key}
            style={[styles.page, { width: layoutWidth }]}
            collapsable={false}
            accessibilityElementsHidden={index !== selectedIndex}
            importantForAccessibility={
              index === selectedIndex ? 'auto' : 'no-hide-descendants'
            }
            {...(IS_WEB
              ? {
                  'aria-hidden': index !== selectedIndex,
                  'inert': index !== selectedIndex,
                  'dataSet': { fluidTabsPage: String(index) },
                  // RN Web does not synthesize onScrollBeginDrag. Cancel on
                  // user input, since programmatic scroll events are ambiguous.
                  'onPointerDown': () => onWebScrollStart(index),
                }
              : null)}
          >
            {shouldRender ? (
              <TabIndexContext.Provider value={index}>
                {tab.children}
              </TabIndexContext.Provider>
            ) : null}
          </View>
        );
      })}
    </Animated.View>
  );

  // With nativeHeaderScroll the native host keeps a single chrome above the
  // pager. Without it, iOS hosts the chrome inside each page's scroll view.
  // The chrome element is created on every render, so this value is as well.
  const nativeChrome = { chrome, width: layoutWidth, pagerTranslateX };
  const pagerHost = (
    <NativeChromeContext.Provider
      value={nativeHeaderScroll ? null : nativeChrome}
    >
      <View style={styles.pagerHost}>{pagerRow}</View>
    </NativeChromeContext.Provider>
  );

  return (
    <InitialLayoutContext.Provider value={initialLayoutSpacers}>
      <InitialLayoutReadyContext.Provider value={initialLayoutReady}>
        {/* Each child of the host is a view of the container's own. The
            host's gesture would bind to a Gesture Handler button instead, if
            one were the host's first view. */}
        <SingleHeaderHost
          enabled={nativeHeaderScroll}
          activeIndex={activeIndex}
          paging={nativePaging}
          ref={webScrollRef}
          style={[
            styles.container,
            containerStyle,
            !initialLayoutReady && styles.hidden,
          ]}
          pointerEvents={initialLayoutReady ? 'auto' : 'none'}
          accessibilityElementsHidden={!initialLayoutReady}
          importantForAccessibility={
            initialLayoutReady ? 'auto' : 'no-hide-descendants'
          }
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            onContainerLayout(width, height);
            recordViewport(width, height);
          }}
          // A bottom bar is no part of the header, so it is kept out of the
          // native host, where a drag on it would scroll the active list.
          outsideHost={
            tabBarAtBottom ? (
              <View
                style={
                  // Above the bars of the pagers this one sits in, which are
                  // drawn over the bottom of its pages too.
                  outerBottomBarsHeight > 0
                    ? [
                        styles.bottomTabBarSlot,
                        { bottom: outerBottomBarsHeight },
                      ]
                    : styles.bottomTabBarSlot
                }
                pointerEvents="box-none"
              >
                {tabBarNode}
              </View>
            ) : null
          }
        >
          {IS_WEB ? (
            <GestureDetector gesture={verticalGesture} touchAction="pan-x">
              <View style={styles.webChrome} pointerEvents="box-none">
                {chrome}
              </View>
            </GestureDetector>
          ) : Platform.OS === 'ios' && !nativeHeaderScroll ? null : (
            chrome
          )}
          {IS_WEB ? (
            <GestureDetector gesture={pagerGestures} touchAction="pan-y">
              {pagerHost}
            </GestureDetector>
          ) : (
            pagerHost
          )}
        </SingleHeaderHost>
      </InitialLayoutReadyContext.Provider>
    </InitialLayoutContext.Provider>
  );
}

// Avoid reconciling the content solely for a native gesture config update.
// Native gestures attach at ContainerImpl's root and their hooks update the
// handler configuration there. The content only hosts a detector on web,
// where its complete gesture object must participate in the comparison.
function arePropsEqual(
  prev: ContainerContentProps,
  next: ContainerContentProps
) {
  const prevRecord = prev as unknown as Record<string, unknown>;
  const nextRecord = next as unknown as Record<string, unknown>;
  for (const key in nextRecord) {
    if ((key === 'pagerGestures' || key === 'verticalGesture') && !IS_WEB)
      continue;
    if (!Object.is(prevRecord[key], nextRecord[key])) return false;
  }
  for (const key in prevRecord) {
    if (!(key in nextRecord)) return false;
  }
  return true;
}

const ContainerContent = memo(ContainerContentBase, arePropsEqual);

function useTabNavigation({
  controlledIndex,
  lastNotifiedIndex,
  containerRef,
  tabCount,
  activeIndex,
  pageWidth,
  translateX,
  isPanning,
  nativePaging,
  reduceMotionSV,
  syncLists,
  alignList,
  perPageScrollY,
  scrollY,
  scrollToTopIndex,
  scrollToTopOffset,
  cancelScrollToTop,
  headerHeight,
  minHeaderHeight,
  listRefs,
  listMounted,
  scrollToTopOnTabPress,
  animateTabPress,
  handleIndexChange,
}: {
  controlledIndex: number | undefined;
  lastNotifiedIndex: RefObject<number | undefined>;
  containerRef: Ref<TabsRef>;
  tabCount: number;
  activeIndex: SharedValue<number>;
  pageWidth: SharedValue<number>;
  translateX: SharedValue<number>;
  isPanning: SharedValue<boolean>;
  nativePaging: SharedValue<boolean>;
  reduceMotionSV: SharedValue<boolean>;
  syncLists: (excludeIndex?: number) => void;
  alignList: (index: number, target: number, stopMomentum?: boolean) => void;
  perPageScrollY: SharedValue<number>[];
  scrollY: SharedValue<number>;
  scrollToTopIndex: SharedValue<number>;
  scrollToTopOffset: SharedValue<number>;
  cancelScrollToTop: () => void;
  headerHeight: SharedValue<number>;
  minHeaderHeight: number;
  listRefs: AnimatedRef<any>[];
  listMounted: SharedValue<boolean>[];
  scrollToTopOnTabPress: boolean;
  animateTabPress: boolean;
  handleIndexChange: (index: number, notifyParent?: boolean) => void;
}) {
  const prepareForIndexChange = useCallback(
    (currentIndex: number, nextIndex: number) => {
      'worklet';
      // Clamped for the same reason as syncLists: never propagate a
      // synthetic negative pull offset into the pages' scroll state.
      const sourceY = Math.max(0, scrollY.value);
      const collapseRange = getHeaderCollapseRange(
        headerHeight.value,
        minHeaderHeight
      );

      for (let i = 0; i < listRefs.length; i++) {
        const ref = listRefs[i];
        const y = perPageScrollY[i];
        if (!ref || !y) continue;

        let target: number | null = null;
        if (sourceY < collapseRange) {
          target = sourceY;
        } else if (y.value < collapseRange) {
          target = collapseRange;
        } else if (i === currentIndex) {
          target = y.value;
        }

        if (target !== null && (target !== y.value || i === currentIndex)) {
          alignList(i, target, i === currentIndex);
        }
      }

      const nextY = perPageScrollY[nextIndex];
      if (nextY) scrollY.value = nextY.value;
    },
    [
      alignList,
      scrollY,
      headerHeight,
      minHeaderHeight,
      listRefs,
      perPageScrollY,
    ]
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
        activeIndex.value = clamped;
        prepareForIndexChange(current, clamped);

        if (!animated || reduceMotionSV.value) {
          translateX.value = target;
          syncLists(clamped);
          nativePaging.value = false;
        } else {
          const duration =
            SNAP_DURATION_BASE + distance * SNAP_DURATION_PER_PAGE;
          translateX.value = withTiming(
            target,
            { duration, easing: Easing.out(Easing.quad) },
            (finished) => {
              if (!finished) return;
              syncLists(clamped);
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
      prepareForIndexChange,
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
      scrollToMountedRef(ref, listMounted[i], 0, y.value, false);
      cancelAnimation(scrollToTopOffset);
      cancelAnimation(scrollY);
      const currentY = Math.max(0, y.value);
      scrollToTopIndex.value = i;
      if (currentY <= 0 || reduceMotionSV.value) {
        scrollToTopOffset.value = 0;
        y.value = 0;
        if (activeIndex.value === i) scrollY.value = 0;
        scrollToMountedRef(ref, listMounted[i], 0, 0, false);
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
        scrollToMountedRef(ref, listMounted[i], 0, 0, false);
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

  return handleTabPress;
}

function useContainerMeasurements({
  pinnedHeaderHeight,
  topInsetOverride,
  hasPinnedHeader,
  hasHeader,
  estimatedHeaderHeight,
  minPageContentHeight,
  screenHeight,
  topTabBarHeight,
  swipeBottomBarsHeight,
  swipeGestureTopInset,
  swipeEdgeMargin,
}: {
  pinnedHeaderHeight: ContainerProps['pinnedHeaderHeight'];
  topInsetOverride: ContainerProps['topInset'];
  hasPinnedHeader: boolean;
  hasHeader: boolean;
  estimatedHeaderHeight: number;
  minPageContentHeight: ContainerProps['minPageContentHeight'];
  screenHeight: number;
  topTabBarHeight: number;
  swipeBottomBarsHeight: number;
  swipeGestureTopInset: ContainerProps['swipeGestureTopInset'];
  swipeEdgeMargin: number;
}) {
  const { top: safeTopInset, bottom: bottomInset } = useSafeAreaInsets();
  const topInset =
    topInsetOverride != null && Number.isFinite(topInsetOverride)
      ? Math.max(0, topInsetOverride)
      : safeTopInset;
  const [measuredPinnedTotal, setMeasuredPinnedTotal] = useState(0);
  const pinnedTotal =
    pinnedHeaderHeight != null
      ? pinnedHeaderHeight + topInset
      : hasPinnedHeader
        ? Math.max(measuredPinnedTotal, topInset)
        : topInset;
  const resolvedPinnedHeaderHeight = Math.max(0, pinnedTotal - topInset);
  const [lastHeaderHeight, setMeasuredHeaderHeight] = useState(
    estimatedHeaderHeight
  );
  const measuredHeaderHeight = hasHeader ? lastHeaderHeight : 0;
  const [measuredContainerHeight, setMeasuredContainerHeight] = useState(0);
  const [measuredContainerWidth, setMeasuredContainerWidth] = useState(0);

  const resolvedMinContentHeight =
    minPageContentHeight ??
    (measuredContainerHeight || screenHeight) + measuredHeaderHeight;
  const resolvedSwipeGestureTopInset =
    swipeGestureTopInset === 'auto'
      ? pinnedTotal + topTabBarHeight
      : Math.max(0, swipeGestureTopInset ?? 0);
  // A tab bar at the bottom is drawn inside the view the pager's pan is on,
  // so the pan sees a touch on it. No swipe starts in the strip kept for the
  // bar: from the bottom edge, the safe area and the room left for bars.
  const swipeGestureBottomInset =
    swipeBottomBarsHeight > 0 ? swipeBottomBarsHeight + bottomInset : 0;
  const availableHeight = measuredContainerHeight || screenHeight;
  const pagerPanHitSlop = useMemo(() => {
    const top = Math.min(
      Math.max(0, availableHeight - 1),
      resolvedSwipeGestureTopInset
    );
    return {
      ...(swipeEdgeMargin > 0
        ? {
            left: -swipeEdgeMargin,
          }
        : null),
      ...(resolvedSwipeGestureTopInset > 0 ? { top: -top } : null),
      ...(swipeGestureBottomInset > 0
        ? {
            bottom: -Math.min(
              Math.max(0, availableHeight - 1 - top),
              swipeGestureBottomInset
            ),
          }
        : null),
    };
  }, [
    availableHeight,
    resolvedSwipeGestureTopInset,
    swipeGestureBottomInset,
    swipeEdgeMargin,
  ]);

  return {
    topInset,
    bottomInset,
    pinnedTotal,
    resolvedPinnedHeaderHeight,
    setMeasuredHeaderHeight,
    setMeasuredContainerHeight,
    setMeasuredContainerWidth,
    measuredContainerWidth,
    setMeasuredPinnedTotal,
    measuredHeaderHeight,
    resolvedMinContentHeight,
    pagerPanHitSlop,
  };
}

function useContainerAnimatedStyles({
  scrollY,
  activeIndex,
  perPageScrollY,
  scrollToTopIndex,
  scrollToTopOffset,
  tabCount,
  translateX,
  usesCustomPullSV,
  refreshStates,
  pullDownBehavior,
  headerHeight,
  minHeaderHeight,
}: {
  scrollY: SharedValue<number>;
  activeIndex: SharedValue<number>;
  perPageScrollY: SharedValue<number>[];
  scrollToTopIndex: SharedValue<number>;
  scrollToTopOffset: SharedValue<number>;
  tabCount: number;
  translateX: SharedValue<number>;
  usesCustomPullSV: SharedValue<boolean>;
  refreshStates: SharedValue<RefreshTabState[]>;
  pullDownBehavior: ContainerProps['pullDownBehavior'];
  headerHeight: SharedValue<number>;
  minHeaderHeight: number;
}) {
  const pullIndicatorStyle = useAnimatedStyle(() => {
    'worklet';
    const offset = getHeaderScrollOffset(
      activeIndex.value,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex.value,
      scrollToTopOffset.value
    );
    const reveal = interpolate(-offset, [0, PULL_HOLD_OFFSET], [0, 1], 'clamp');
    const refresh = refreshStates.value[activeIndex.value];
    return {
      opacity:
        refresh?.canRefresh || refresh?.refreshing || refresh?.pending
          ? reveal
          : 0,
      transform: [{ scale: 0.6 + 0.4 * reveal }],
    };
  });

  // How far a custom pull has carried the pages down is a value of its own, so
  // this style, which moves the whole row of pages, is redone when the row
  // moves and not on every scroll event.
  const pagerPullY = useDerivedValue(() => {
    'worklet';
    if (!usesCustomPullSV.value) return 0;
    const offset = getHeaderScrollOffset(
      activeIndex.value,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex.value,
      scrollToTopOffset.value
    );
    return offset < 0 ? -offset : 0;
  });
  const pagerStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [
        { translateX: translateX.value },
        { translateY: pagerPullY.value },
      ],
    };
  });

  const stretch = pullDownBehavior === 'stretch';
  // The header's position is a value of its own. Once the header has folded
  // away it stops changing, and the style is left alone for the rest of the
  // scroll.
  const collapsibleHeaderY = useDerivedValue(() => {
    'worklet';
    // Until the header height is known (measured via onLayout, or seeded by
    // estimatedHeaderHeight) hold the header at rest. Collapsing against a zero
    // height would let the very first scroll nudge the header before the list
    // spacer below has reserved the real space, producing a one-frame jump.
    if (headerHeight.value <= 0) return 0;
    const offset = getHeaderScrollOffset(
      activeIndex.value,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex.value,
      scrollToTopOffset.value
    );
    return collapseTranslateY(
      offset,
      headerHeight.value,
      stretch,
      minHeaderHeight
    );
  });
  const collapsibleHeaderStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ translateY: collapsibleHeaderY.value }] };
  });

  return { pullIndicatorStyle, pagerStyle, collapsibleHeaderStyle };
}

function usePagerOffset({
  activeIndex,
  translateX,
  pageWidth,
  tabCount,
}: {
  activeIndex: SharedValue<number>;
  translateX: SharedValue<number>;
  pageWidth: SharedValue<number>;
  tabCount: number;
}) {
  // A derived value, not a value written by a reaction. Reanimated knows what
  // a derived value outputs and runs whatever reads it afterwards in the same
  // pass. What a reaction writes it does not know about, so the tab pill and
  // an app's own tab bar could run a pass behind the swipe.
  return useDerivedValue(
    () => {
      'worklet';
      if (pageWidth.value <= 0) return activeIndex.value;
      return Math.max(
        0,
        Math.min(-translateX.value / pageWidth.value, tabCount - 1)
      );
    },
    Platform.OS === 'web' ? [tabCount] : undefined
  );
}

function ContainerImpl(props: ContainerImplProps) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const {
    tabs,
    containerRef,
    renderHeader,
    renderPinnedHeader,
    pinnedHeaderHeight,
    topInset: topInsetOverride,
    minHeaderHeight: minHeaderHeightProp,
    tabBarHeight = DEFAULT_TAB_BAR_HEIGHT,
    tabBarPosition: tabBarPositionProp,
    initialIndex = 0,
    index: controlledIndex,
    onIndexChange,
    scrollToTopOnTabPress = true,
    animateTabPress = true,
    renderTabBar,
    containerStyle,
    swipeEnabled = true,
    swipeActivationDistance = DEFAULT_SWIPE_ACTIVATION,
    swipeFailDistance = DEFAULT_SWIPE_FAIL,
    swipeDirectionRatio = DEFAULT_SWIPE_DIRECTION_RATIO,
    headerScrollEnabled = true,
    swipeGestureTopInset = 'auto',
    swipeEdgeMargin: swipeEdgeMarginProp,
    canSwipe,
    springConfig,
    minPageContentHeight,
    estimatedHeaderHeight = 0,
    lazy = false,
    lazyPreloadDistance = 1,
    pullDownBehavior = 'static',
    nativeHeaderScroll,
  } = props;

  const tabCount = tabs.length;
  const startIndex = clampTabIndex(controlledIndex ?? initialIndex, tabCount);
  const resolvedLazyPreloadDistance = Math.max(
    0,
    Number.isFinite(lazyPreloadDistance) ? Math.floor(lazyPreloadDistance) : 1
  );

  const minHeaderHeight =
    minHeaderHeightProp != null && Number.isFinite(minHeaderHeightProp)
      ? Math.max(0, minHeaderHeightProp)
      : 0;

  // The tab bar's height is kept above the pages or below them, never both.
  // At the top it is part of the chrome: the lists' top spacers, the native
  // chrome and where a swipe may start all count it. At the bottom none of
  // those do, and it is room the lists leave below their content instead.
  const tabBarPosition: TabBarPosition =
    tabBarPositionProp === 'bottom' ? 'bottom' : 'top';
  const topTabBarHeight = tabBarPosition === 'bottom' ? 0 : tabBarHeight;
  const bottomTabBarHeight =
    tabBarPosition === 'bottom' && Number.isFinite(tabBarHeight)
      ? Math.max(0, tabBarHeight)
      : 0;

  // The strip at the left edge where a swipe cannot start, and the pager, if
  // any, in a page of which this one sits, with the page that is.
  const swipeEdgeMargin =
    swipeEdgeMarginProp != null && Number.isFinite(swipeEdgeMarginProp)
      ? Math.max(0, swipeEdgeMarginProp)
      : EDGE_SWIPE_MARGIN;
  const parentContext = useContext(TabsContext);
  const pageIndex = useContext(TabIndexContext);
  const ancestorPans = parentContext?.pagerPans ?? NO_PAGER_PANS;
  // A bar at the bottom of a pager this one sits in covers the bottom of this
  // one's pages as well. So its lists leave room for every one of them, and
  // a bar of its own at the bottom is drawn above them.
  const outerBottomBarsHeight = parentContext?.bottomBarsHeight ?? 0;
  const bottomBarsHeight = bottomTabBarHeight + outerBottomBarsHeight;
  const headerHeight = useSharedValue(renderHeader ? estimatedHeaderHeight : 0);
  const {
    topInset,
    bottomInset,
    pinnedTotal,
    resolvedPinnedHeaderHeight,
    setMeasuredHeaderHeight,
    setMeasuredContainerHeight,
    setMeasuredContainerWidth,
    measuredContainerWidth,
    setMeasuredPinnedTotal,
    measuredHeaderHeight,
    resolvedMinContentHeight,
    pagerPanHitSlop,
  } = useContainerMeasurements({
    pinnedHeaderHeight,
    topInsetOverride,
    hasPinnedHeader: !!renderPinnedHeader,
    hasHeader: !!renderHeader,
    estimatedHeaderHeight,
    minPageContentHeight,
    screenHeight,
    topTabBarHeight,
    // Up to the top of this pager's own bar, if it has one at the bottom:
    // the bar, and whatever bars of outer pagers it is drawn above.
    swipeBottomBarsHeight: bottomTabBarHeight > 0 ? bottomBarsHeight : 0,
    swipeGestureTopInset,
    swipeEdgeMargin,
  });
  const effectiveMinHeaderHeight = Math.min(
    minHeaderHeight,
    Math.max(0, measuredHeaderHeight)
  );
  useLayoutEffect(() => {
    // Removing the header must also remove its spacer and collapse range.
    headerHeight.value = measuredHeaderHeight;
  }, [headerHeight, measuredHeaderHeight]);
  const layoutWidth = measuredContainerWidth || screenWidth;
  const handleContainerLayout = useCallback(
    (width: number, height: number) => {
      setMeasuredContainerWidth(width);
      setMeasuredContainerHeight(height);
    },
    [setMeasuredContainerWidth, setMeasuredContainerHeight]
  );

  const scrollY = useSharedValue(0);
  const activeIndex = useSharedValue(startIndex);
  const [selectedIndex, setSelectedIndex] = useState(startIndex);
  const translateX = useSharedValue(-startIndex * layoutWidth);
  const startX = useSharedValue(0);
  const isPanning = useSharedValue(false);
  const nativePaging = useSharedValue(false);
  const pillWidth = useSharedValue(0);
  const momentumActive = useSharedValue(false);
  const grabCatch = useSharedValue(false);

  const {
    sawTouch,
    takesSwipe,
    takesSwipeWithin,
    registerNestedPager,
    headsToPage,
    canMoveToward,
  } = usePagerHandOff({
    parentContext,
    pageIndex,
    tabCount,
    activeIndex,
    isPanning,
    swipeEnabled,
    canSwipe,
  });

  const usesCustomPull = IS_ANDROID && pullDownBehavior === 'stretch';
  const usesCustomPullSV = useSharedValue(usesCustomPull);
  useEffect(() => {
    usesCustomPullSV.value = usesCustomPull;
  }, [usesCustomPull, usesCustomPullSV]);

  const refreshConfigs = useRef<
    ({ refreshing: boolean; onRefresh?: () => void } | null)[]
  >([]);
  const refreshingHold = useSharedValue(false);
  const refreshStates = useSharedValue<RefreshTabState[]>(
    Array.from({ length: tabCount }, () => ({
      canRefresh: false,
      refreshing: false,
      pending: false,
    }))
  );
  const isPulling = useSharedValue(false);

  const { mountedTabIndices, mountTabsAround } = useMountedTabs({
    startIndex,
    tabCount,
    lazy,
    resolvedLazyPreloadDistance,
    activeIndex,
  });

  const pageWidth = useSharedValue(layoutWidth);
  useEffect(() => {
    const resizePager = () => {
      'worklet';
      pageWidth.value = layoutWidth;
      cancelAnimation(translateX);
      translateX.value = -activeIndex.value * layoutWidth;
      // Translation events belong to the previous layout until this finger
      // lifts. Ignore that gesture instead of jumping back to its old origin.
      isPanning.value = false;
      nativePaging.value = false;
    };
    if (IS_WEB) resizePager();
    else runOnUISync(resizePager);
  }, [
    layoutWidth,
    activeIndex,
    pageWidth,
    translateX,
    isPanning,
    nativePaging,
  ]);

  const reduceMotion = useReducedMotion();
  const reduceMotionSV = useSharedValue(reduceMotion);
  useEffect(() => {
    reduceMotionSV.value = reduceMotion;
  }, [reduceMotion, reduceMotionSV]);

  const pagerOffset = usePagerOffset({
    activeIndex,
    translateX,
    pageWidth,
    tabCount,
  });
  // Where the pager is, in pages, without the clamp pagerOffset has, so a page
  // past the first or last one reads below 0 or above the last. For deciding
  // which of two pagers, one in a page of the other, a swipe is for: a pager
  // springing back from past its end is still moving, which the clamped value
  // hides.
  const pagerPosition = useDerivedValue(() => {
    'worklet';
    return pageWidth.value > 0
      ? -translateX.value / pageWidth.value
      : activeIndex.value;
  });

  const {
    listRefs,
    listMounted,
    listScrollMetrics,
    headerScroll,
    perPageScrollY,
    nativeScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    scrollHandlers,
    freezeLists,
    cancelScrollToTop,
    syncLists,
    alignList,
  } = usePagerListState({
    tabCount,
    activeIndex,
    scrollY,
    headerHeight,
    minHeaderHeight: effectiveMinHeaderHeight,
    momentumActive,
    usesCustomPullSV,
    reduceMotionSV,
  });
  const handleWebScrollStart = useCallback(
    (index: number) => {
      // Only used by browser event handlers; no RN/UI crossing on web.
      if (
        scrollToTopIndex.value === index ||
        headerScroll.index.value === index
      )
        cancelScrollToTop();
    },
    [scrollToTopIndex, cancelScrollToTop, headerScroll]
  );
  const webScrollRef = useWebWheelScroll({
    activeIndex,
    perPageScrollY,
    listRefs,
    headerScroll,
    cancelScrollToTop,
    headerScrollEnabled,
    reduceMotion,
  });

  const spring = useMemo(
    () => ({ ...DEFAULT_SPRING, ...(springConfig ?? {}) }),
    [springConfig]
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

  const reportRefreshConfig = useCallback(
    (
      index: number,
      config: { refreshing: boolean; onRefresh?: () => void } | null
    ) => {
      refreshConfigs.current[index] = config;
      const canRefresh = typeof config?.onRefresh === 'function';
      const nowRefreshing = !!config?.refreshing;
      // Native SharedValue setters are queued. Reading and replacing this
      // array on RN can lose registrations from sibling layout effects, or a
      // pending request set by a UI gesture. Reconcile the whole update on UI.
      const applyConfig = () => {
        'worklet';
        const next = [...refreshStates.value];
        const wasRefreshing = !!next[index]?.refreshing;
        next[index] = { canRefresh, refreshing: nowRefreshing, pending: false };
        refreshStates.value = next;
        if (index === clampTabIndex(activeIndex.value, tabCount)) {
          if (!nowRefreshing) refreshingHold.value = false;
          else if (!wasRefreshing) refreshingHold.value = true;
        }
      };
      if (IS_WEB) applyConfig();
      else runOnUISync(applyConfig);
    },
    [tabCount, activeIndex, refreshingHold, refreshStates]
  );

  const triggerActiveRefresh = useCallback(
    (index: number) => {
      // Preserve the originating tab across the asynchronous UI -> RN handoff.
      const config = refreshConfigs.current[index];
      if (config?.onRefresh && !config.refreshing) {
        // The adapter always reports again after the callback's React commit,
        // including when `refreshing` remains false or the callback throws.
        config.onRefresh();
      } else {
        // The control may have changed between the UI release and RN handoff.
        reportRefreshConfig(index, config ?? null);
      }
    },
    [reportRefreshConfig]
  );

  const {
    listNativeGestures,
    hostNativeGesture,
    pagerGestures,
    pullPanGesture,
    pagerPanGesture,
  } = usePagerGestures({
    swipeEnabled,
    swipeActivationDistance,
    swipeFailDistance,
    swipeDirectionRatio,
    headerScrollEnabled,
    headerScroll,
    pagerPanHitSlop,
    swipeGestureTopInset,
    topTabBarHeight,
    headerHeight,
    minHeaderHeight: effectiveMinHeaderHeight,
    scrollToTopIndex,
    scrollToTopOffset,
    pullDownBehavior,
    pinnedTotal,
    spring,
    tabCount,
    activeIndex,
    momentumActive,
    grabCatch,
    listRefs,
    listMounted,
    perPageScrollY,
    isPanning,
    nativePaging,
    startX,
    translateX,
    pageWidth,
    reduceMotionSV,
    freezeLists,
    cancelScrollToTop,
    syncLists,
    scrollY,
    handleIndexChange,
    usesCustomPullSV,
    isPulling,
    refreshingHold,
    refreshStates,
    triggerActiveRefresh,
    sawTouch,
    takesSwipe,
    takesSwipeWithin,
    ancestorPans,
    nativeHeaderScroll,
  });
  // This pager's pan ahead of those it sits in, for the pagers in its pages.
  const pagerPans = useMemo<PagerPan[]>(
    () => [
      { handlerTag: pagerPanGesture.handlerTag, panning: isPanning },
      ...ancestorPans,
    ],
    [pagerPanGesture.handlerTag, isPanning, ancestorPans]
  );

  const handleHeaderHeight = useCallback(
    (nextHeaderHeight: number) => {
      headerHeight.value = nextHeaderHeight;
      setMeasuredHeaderHeight(nextHeaderHeight);
    },
    [headerHeight, setMeasuredHeaderHeight]
  );

  const { pullIndicatorStyle, pagerStyle, collapsibleHeaderStyle } =
    useContainerAnimatedStyles({
      scrollY,
      activeIndex,
      perPageScrollY,
      scrollToTopIndex,
      scrollToTopOffset,
      tabCount,
      translateX,
      usesCustomPullSV,
      refreshStates,
      pullDownBehavior,
      headerHeight,
      minHeaderHeight: effectiveMinHeaderHeight,
    });

  const handleTabPress = useTabNavigation({
    controlledIndex,
    lastNotifiedIndex,
    containerRef,
    tabCount,
    activeIndex,
    pageWidth,
    translateX,
    isPanning,
    nativePaging,
    reduceMotionSV,
    syncLists,
    alignList,
    perPageScrollY,
    scrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    cancelScrollToTop,
    headerHeight,
    minHeaderHeight: effectiveMinHeaderHeight,
    listRefs,
    listMounted,
    scrollToTopOnTabPress,
    animateTabPress,
    handleIndexChange,
  });

  const contextValue: InternalTabsContextValue = useMemo(
    () => ({
      scrollY,
      headerHeight,
      activeIndex,
      momentumActive,
      pagerOffset,
      pagerPosition,
      pagerPanning: isPanning,
      pillWidth,
      pinnedHeaderHeight: resolvedPinnedHeaderHeight,
      headerHeightValue: measuredHeaderHeight,
      tabBarHeight: topTabBarHeight,
      topInset,
      minHeaderHeight: effectiveMinHeaderHeight,
      bottomInset: bottomInset + bottomBarsHeight,
      bottomBarsHeight,
      minPageContentHeight: resolvedMinContentHeight,
      listRefs,
      listMounted,
      listScrollMetrics,
      perPageScrollY,
      nativeScrollY,
      scrollToTopIndex,
      scrollToTopOffset,
      scrollHandlers,
      listNativeGestures,
      hostNativeGesture,
      pullPanGesture,
      pagerPanGesture,
      pagerPans,
      registerNestedPager,
      headsToPage,
      canMoveToward,
      pullDownBehavior,
      usesCustomPullSV,
      usesCustomPull,
      reportRefreshConfig,
    }),
    // Shared values and per-tab refs stay stable until ContainerImpl remounts.
    // Scroll handlers capture those stable values; gestures resolve relations
    // by stable handler tags. Rebuilding this context for their wrapper/array
    // identities would rerender every list on unrelated Container renders.
    // What nested pagers go by is listed: it is new only when this pager's
    // place among other pagers, or whether it swipes, has changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      resolvedPinnedHeaderHeight,
      measuredHeaderHeight,
      topTabBarHeight,
      topInset,
      effectiveMinHeaderHeight,
      bottomInset,
      bottomBarsHeight,
      resolvedMinContentHeight,
      tabCount,
      pullDownBehavior,
      usesCustomPull,
      reportRefreshConfig,
      pagerPans,
      registerNestedPager,
      headsToPage,
      canMoveToward,
    ]
  );

  const content = (
    <ContainerContent
      tabs={tabs}
      renderHeader={renderHeader}
      renderPinnedHeader={renderPinnedHeader}
      renderTabBar={renderTabBar}
      containerStyle={containerStyle}
      pinnedHeaderHeight={pinnedHeaderHeight}
      pinnedTotal={pinnedTotal}
      resolvedPinnedHeaderHeight={resolvedPinnedHeaderHeight}
      tabBarHeight={tabBarHeight}
      tabBarPosition={tabBarPosition}
      topTabBarHeight={topTabBarHeight}
      outerBottomBarsHeight={outerBottomBarsHeight}
      topInset={topInset}
      bottomInset={bottomInset}
      minHeaderHeight={effectiveMinHeaderHeight}
      scrollY={scrollY}
      perPageScrollY={perPageScrollY}
      scrollToTopIndex={scrollToTopIndex}
      scrollToTopOffset={scrollToTopOffset}
      headerHeight={headerHeight}
      activeIndex={activeIndex}
      selectedIndex={selectedIndex}
      pagerOffset={pagerOffset}
      pillWidth={pillWidth}
      pullDownBehavior={pullDownBehavior}
      onTabPress={handleTabPress}
      onWebScrollStart={handleWebScrollStart}
      webScrollRef={webScrollRef}
      onContainerLayout={handleContainerLayout}
      onPinnedHeaderHeight={setMeasuredPinnedTotal}
      onHeaderHeight={handleHeaderHeight}
      collapsibleHeaderStyle={collapsibleHeaderStyle}
      pullIndicatorStyle={pullIndicatorStyle}
      pagerGestures={pagerGestures}
      verticalGesture={pullPanGesture}
      layoutWidth={layoutWidth}
      tabCount={tabCount}
      pagerStyle={pagerStyle}
      pagerTranslateX={translateX}
      nativePaging={nativePaging}
      nativeHeaderScroll={nativeHeaderScroll}
      lazy={lazy}
      mountedTabIndices={mountedTabIndices}
    />
  );

  return (
    <TabsContext.Provider value={contextValue}>
      {IS_WEB ? (
        content
      ) : (
        /* Cover both pages and overlay chrome; each pan applies its own
           exclusion zone to decide where a gesture may start. */
        <InterceptingGestureDetector
          gesture={pagerGestures}
          touchAction="pan-y"
        >
          {content}
        </InterceptingGestureDetector>
      )}
    </TabsContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  // Until the first layout is measured and the page spacer agrees with it.
  hidden: { opacity: 0 },
  webChrome: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
  pinnedHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    elevation: 1000,
  },
  collapsibleHeader: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 10,
  },
  tabBarSlot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  // After the pages, so over them. It is as tall as the bar drawn in it.
  bottomTabBarSlot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
  // Below the collapsible header (zIndex 10): hidden until the header rides
  // down with a pull and reveals it.
  pullIndicator: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 5,
  },
  pagerHost: { flex: 1, overflow: 'hidden' },
  // direction:'ltr' pins the pager row so the manual translateX math stays
  // valid under RTL locales (RN otherwise auto-flips row layout). It is a
  // valid Yoga style on native, but react-native-web rejects `direction` as a
  // style prop, so apply it on native only — web is LTR by default.
  pager: {
    flexDirection: 'row',
    flex: 1,
    ...(Platform.OS === 'web' ? null : { direction: 'ltr' as const }),
  },
  page: { height: '100%', overflow: 'hidden' },
});
