import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ContainerProps, TabBarPosition } from '../types';

const DEFAULT_TAB_BAR_HEIGHT = 56;
const EDGE_SWIPE_MARGIN = 20;

/** A finite prop, kept to zero or more, or `fallback` when it is missing or not finite. */
function nonNegative(value: number | null | undefined, fallback: number) {
  return value != null && Number.isFinite(value)
    ? Math.max(0, value)
    : fallback;
}

/**
 * Where the pager's pan may not start: within `edge` of the left edge, under
 * `top` of chrome, and over `bottom` kept for bars at the bottom. At least a
 * point of the pager is always left to start on.
 */
function pagerHitSlop(
  availableHeight: number,
  edge: number,
  top: number,
  bottom: number
) {
  const topSlop = Math.min(Math.max(0, availableHeight - 1), top);
  const bottomSlop = Math.min(
    Math.max(0, availableHeight - 1 - topSlop),
    bottom
  );
  return {
    ...(edge > 0 ? { left: -edge } : null),
    ...(top > 0 ? { top: -topSlop } : null),
    ...(bottom > 0 ? { bottom: -bottomSlop } : null),
  };
}

/** Measured and reserved space for the header, pager and nested tab bars. */
export function useContainerLayout(
  {
    renderHeader,
    renderPinnedHeader,
    pinnedHeaderHeight,
    topInset: topInsetOverride,
    minHeaderHeight: minHeaderHeightProp,
    tabBarHeight = DEFAULT_TAB_BAR_HEIGHT,
    tabBarPosition: tabBarPositionProp,
    estimatedHeaderHeight = 0,
    minPageContentHeight,
    swipeGestureTopInset = 'auto',
    swipeEdgeMargin: swipeEdgeMarginProp,
  }: ContainerProps,
  outerBottomBarsHeight: number
) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const minHeaderHeight = nonNegative(minHeaderHeightProp, 0);

  // The tab bar's height is kept above the pages or below them, never both.
  // At the top it is part of the chrome: the lists' top spacers, the native
  // chrome and where a swipe may start all count it. At the bottom none of
  // those do, and it is room the lists leave below their content instead.
  const tabBarPosition: TabBarPosition =
    tabBarPositionProp === 'bottom' ? 'bottom' : 'top';
  const topTabBarHeight = tabBarPosition === 'bottom' ? 0 : tabBarHeight;
  const bottomTabBarHeight =
    tabBarPosition === 'bottom' ? nonNegative(tabBarHeight, 0) : 0;

  const swipeEdgeMargin = nonNegative(swipeEdgeMarginProp, EDGE_SWIPE_MARGIN);
  // A nested pager also leaves room for bottom bars that cover its pages.
  const bottomBarsHeight = bottomTabBarHeight + outerBottomBarsHeight;
  const swipeBottomBarsHeight = bottomTabBarHeight > 0 ? bottomBarsHeight : 0;
  const headerHeight = useSharedValue(renderHeader ? estimatedHeaderHeight : 0);
  const { top: safeTopInset, bottom: bottomInset } = useSafeAreaInsets();
  const topInset = nonNegative(topInsetOverride, safeTopInset);
  const [measuredPinnedTotal, setMeasuredPinnedTotal] = useState(0);
  const pinnedTotal =
    pinnedHeaderHeight != null
      ? pinnedHeaderHeight + topInset
      : renderPinnedHeader
        ? Math.max(measuredPinnedTotal, topInset)
        : topInset;
  const resolvedPinnedHeaderHeight = Math.max(0, pinnedTotal - topInset);
  const [lastHeaderHeight, setMeasuredHeaderHeight] = useState(
    estimatedHeaderHeight
  );
  const measuredHeaderHeight = renderHeader ? lastHeaderHeight : 0;
  const [measuredContainerHeight, setMeasuredContainerHeight] = useState(0);
  const [measuredContainerWidth, setMeasuredContainerWidth] = useState(0);

  const resolvedMinContentHeight =
    minPageContentHeight ??
    (measuredContainerHeight || screenHeight) + measuredHeaderHeight;
  const resolvedSwipeGestureTopInset =
    swipeGestureTopInset === 'auto'
      ? pinnedTotal + topTabBarHeight
      : Math.max(0, swipeGestureTopInset);
  // A tab bar at the bottom is drawn inside the view the pager's pan is on,
  // so the pan sees a touch on it. No swipe starts in the strip kept for the
  // bar: from the bottom edge, the safe area and the room left for bars.
  const swipeGestureBottomInset =
    swipeBottomBarsHeight > 0 ? swipeBottomBarsHeight + bottomInset : 0;
  const availableHeight = measuredContainerHeight || screenHeight;
  const pagerPanHitSlop = useMemo(
    () =>
      pagerHitSlop(
        availableHeight,
        swipeEdgeMargin,
        resolvedSwipeGestureTopInset,
        swipeGestureBottomInset
      ),
    [
      availableHeight,
      resolvedSwipeGestureTopInset,
      swipeGestureBottomInset,
      swipeEdgeMargin,
    ]
  );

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

  const handleHeaderHeight = useCallback(
    (nextHeaderHeight: number) => {
      headerHeight.value = nextHeaderHeight;
      setMeasuredHeaderHeight(nextHeaderHeight);
    },
    [headerHeight, setMeasuredHeaderHeight]
  );

  return {
    topInset,
    bottomInset,
    pinnedTotal,
    resolvedPinnedHeaderHeight,
    measuredHeaderHeight,
    minHeaderHeight: effectiveMinHeaderHeight,
    headerHeight,
    tabBarPosition,
    tabBarHeight,
    topTabBarHeight,
    outerBottomBarsHeight,
    bottomBarsHeight,
    layoutWidth,
    resolvedMinContentHeight,
    swipeGestureTopInset,
    pagerPanHitSlop,
    handleHeaderHeight,
    handleContainerLayout,
    setMeasuredPinnedTotal,
  };
}

export type ContainerLayout = ReturnType<typeof useContainerLayout>;
