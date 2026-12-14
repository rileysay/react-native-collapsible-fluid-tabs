import { useCallback, useContext, useMemo } from 'react';
import { Platform } from 'react-native';
import {
  GestureStateManager,
  useCompetingGestures,
  usePanGesture,
} from 'react-native-gesture-handler';
import {
  cancelAnimation,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { TabIndexContext, TabsContext } from '../context';
import type { ContainerProps, PagerPan } from '../types';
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
  getHeaderScrollOffset,
  releaseTravel,
  resolveSnapIndex,
  rubberBand,
  touchCentreShift,
  undoRubberBand,
} from '../utils/paging';
import { scrollToMountedRef } from '../utils/scrollRef';
import { DEFAULT_SPRING, fitSettleSpring } from '../utils/settleSpring';
import type { ContainerLayout } from './useContainerLayout';
import { useCustomPullGesture } from './useCustomPullGesture';
import { useDirectionalPan } from './useDirectionalPan';
import { usePagerHandOff } from './usePagerHandOff';
import type { PagerListState } from './usePagerListState';
import { useNativeListGestures } from './useNativeListGestures';
import type { PagerMotion } from './usePagerMotion';
import type { RefreshState } from './useRefreshState';
import { useWebContentDrag } from './useWebContentDrag';

// iOS and Android let the native ScrollView catch its own momentum, including
// touches on iOS chrome. Web still needs an explicit stop command.
const NEEDS_EXPLICIT_GRAB_STOP = Platform.OS === 'web';
// How near the page it is settling on a page counts as there already: a finger
// landing on it does not stop it (see onTouchesDown), and a swipe takes it as
// one at rest (see onActivate). Stopping a page this close and letting it go
// again showed as a hitch of a point or two after each short drag that sprang
// back.
const SETTLED_WITHIN = 4;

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

export function usePagerGestures({
  props,
  motion,
  layout,
  lists,
  refresh,
  handleIndexChange,
}: {
  props: ContainerProps & { nativeHeaderScroll: boolean };
  motion: PagerMotion;
  layout: ContainerLayout;
  lists: PagerListState;
  refresh: RefreshState;
  handleIndexChange: (index: number) => void;
}) {
  const {
    swipeEnabled = true,
    swipeActivationDistance = DEFAULT_SWIPE_ACTIVATION,
    swipeFailDistance = DEFAULT_SWIPE_FAIL,
    swipeDirectionRatio = DEFAULT_SWIPE_DIRECTION_RATIO,
    headerScrollEnabled = true,
    pullDownBehavior,
    canSwipe,
    nativeHeaderScroll,
    springConfig,
  } = props;
  const {
    pagerPanHitSlop,
    swipeGestureTopInset,
    topTabBarHeight,
    headerHeight,
    minHeaderHeight,
    pinnedTotal,
  } = layout;
  const {
    activeIndex,
    isPanning,
    nativePaging,
    translateX,
    pageWidth,
    reduceMotionSV,
  } = motion;
  const {
    listRefs,
    listMounted,
    headerScroll,
    scrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    perPageScrollY,
    momentumActive,
    stopActiveMomentum,
    cancelScrollToTop,
    syncLists,
  } = lists;
  const {
    usesCustomPullSV,
    isPulling,
    refreshingHold,
    refreshStates,
    triggerActiveRefresh,
  } = refresh;
  const tabCount = listRefs.length;
  const startX = useSharedValue(0);
  const grabCatch = useSharedValue(false);

  const parentContext = useContext(TabsContext);
  const pageIndex = useContext(TabIndexContext);
  const ancestorPans = parentContext?.pagerPans ?? NO_PAGER_PANS;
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

  const spring = useMemo(
    () => ({ ...DEFAULT_SPRING, ...(springConfig ?? {}) }),
    [springConfig]
  );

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
        stopActiveMomentum();
      }
      return false;
    },
    [ancestorPanning, takesSwipe, grabCatch, stopActiveMomentum]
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
      syncLists({ excludeIndex: index });
      nativePaging.value = false;
      return;
    }
    translateX.value = withSpring(
      target,
      fitSettleSpring(spring, target - translateX.value, 0),
      (finished) => {
        if (!finished) return;
        // As a tab press does when its slide ends, which this may have replaced.
        syncLists({ excludeIndex: index });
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
  const getChromeBottom = useCallback(() => {
    'worklet';
    const offset = getHeaderScrollOffset(
      activeIndex.value,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex.value,
      scrollToTopOffset.value
    );
    return (
      pinnedTotal +
      topTabBarHeight +
      headerHeight.value +
      collapseTranslateY(
        offset,
        headerHeight.value,
        pullDownBehavior === 'stretch',
        minHeaderHeight
      )
    );
  }, [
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
  ]);
  const containsHeaderTouch = useCallback(
    (y: number) => {
      'worklet';
      return y >= pinnedTotal && y < getChromeBottom();
    },
    [pinnedTotal, getChromeBottom]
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
    useMemo<PanConfig>(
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
          headerScroll.cancel();
          if (swipeGestureTopInset === 'auto' && !isPanning.value) {
            // Qualify the start against the visible chrome on UI. A static hitSlop
            // based on expanded height wrongly excludes list content after collapse.
            const touch = e.allTouches[0];
            if (touch && touch.y < getChromeBottom()) {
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
              scrollToMountedRef(ref, listMounted[i], y.value, true);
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
          if (grabCatch.value || momentumActive.value) stopActiveMomentum();
          syncLists({ excludeIndex: activeIndex.value });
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
          if (nextIndex !== prevIndex) momentumActive.value = false;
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
          syncLists({ excludeIndex: nextIndex });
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
        getChromeBottom,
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
        stopActiveMomentum,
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
  const { listNativeGestures, hostNativeGesture, pullAlongside } =
    useNativeListGestures({
      tabCount,
      nativeHeaderScroll,
      pagerPanHandlerTag: pagerPanGesture.handlerTag,
      ancestorPans,
      headerScroll,
    });

  const customPullPan = useCustomPullGesture({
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

  // This pager's pan ahead of those it sits in, for the pagers in its pages.
  const pagerPans = useMemo<PagerPan[]>(
    () => [
      { handlerTag: pagerPanGesture.handlerTag, panning: isPanning },
      ...ancestorPans,
    ],
    [pagerPanGesture.handlerTag, isPanning, ancestorPans]
  );

  return {
    pagerPans,
    registerNestedPager,
    headsToPage,
    canMoveToward,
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
