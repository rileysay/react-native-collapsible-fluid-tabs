import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type Ref,
} from 'react';
import { Platform } from 'react-native';
import { InterceptingGestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';

import { TabsContext } from '../context';
import type {
  ContainerProps,
  InternalTabsContextValue,
  TabsRef,
} from '../types';
import { extractTabs, type ExtractedTab } from '../utils/children';
import { clampTabIndex } from '../utils/paging';
import { ContainerContent } from './ContainerContent';
import {
  canUseNativeHeaderScroll,
  warnIfNativeHeaderViewsMissing,
} from './SingleHeader';
import { useContainerLayout } from './useContainerLayout';
import { usePagerGestures } from './usePagerGestures';
import { usePagerListState } from './usePagerListState';
import { usePagerMotion } from './usePagerMotion';
import { useRefreshState } from './useRefreshState';
import { useTabNavigation } from './useTabNavigation';
import { useWebWheelScroll } from './useWebWheelScroll';

const IS_WEB = Platform.OS === 'web';

/** Coordinates named tab pages, a collapsing header, and an optional pinned header. */
export const Container = forwardRef<TabsRef, ContainerProps>(
  function ContainerInner({ nativeHeaderScroll, ...props }, ref) {
    const tabs = useMemo(() => extractTabs(props.children), [props.children]);
    // Off iOS, or without the native views in the app, the header is drawn
    // as it always has been.
    const singleHeader =
      (nativeHeaderScroll ?? true) && canUseNativeHeaderScroll();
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
          JSON.stringify(tabs.map((tab) => tab.config.name))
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

function ContainerImpl(props: ContainerImplProps) {
  const {
    tabs,
    containerRef,
    initialIndex = 0,
    index,
    onIndexChange,
    scrollToTopOnTabPress,
    animateTabPress,
    lazy,
    lazyPreloadDistance,
    headerScrollEnabled = true,
    pullDownBehavior = 'static',
  } = props;
  const tabCount = tabs.length;
  const startIndex = clampTabIndex(index ?? initialIndex, tabCount);
  const parent = useContext(TabsContext);
  const layout = useContainerLayout(props, parent?.bottomBarsHeight ?? 0);
  const {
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
    handleHeaderHeight,
    handleContainerLayout,
    setMeasuredPinnedTotal,
  } = layout;
  const motion = usePagerMotion(startIndex, tabCount, layoutWidth);
  const {
    activeIndex,
    translateX,
    isPanning,
    nativePaging,
    reduceMotion,
    reduceMotionSV,
    pagerOffset,
    pagerPosition,
  } = motion;
  const pillWidth = useSharedValue(0);
  const refresh = useRefreshState(activeIndex, tabCount, pullDownBehavior);
  const {
    usesCustomPull,
    usesCustomPullSV,
    refreshStates,
    reportRefreshConfig,
  } = refresh;
  const lists = usePagerListState({
    tabCount,
    activeIndex,
    headerHeight,
    minHeaderHeight: effectiveMinHeaderHeight,
    usesCustomPullSV,
    reduceMotionSV,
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
    cancelScrollToTop,
    scrollY,
    momentumActive,
  } = lists;
  const {
    handleTabPress,
    handleIndexChange,
    selectedIndex,
    mountedTabIndices,
  } = useTabNavigation({
    motion,
    lists,
    containerRef,
    startIndex,
    index,
    onIndexChange,
    scrollToTopOnTabPress,
    animateTabPress,
    lazy,
    lazyPreloadDistance,
  });
  const {
    listNativeGestures,
    hostNativeGesture,
    pagerGestures,
    pullPanGesture,
    pagerPanGesture,
    pagerPans,
    registerNestedPager,
    headsToPage,
    canMoveToward,
  } = usePagerGestures({
    props,
    motion,
    layout,
    lists,
    refresh,
    handleIndexChange,
  });

  const handleWebScrollStart = useCallback(
    (pageIndex: number) => {
      // Only used by browser event handlers; no RN/UI crossing on web.
      if (
        scrollToTopIndex.value === pageIndex ||
        headerScroll.index.value === pageIndex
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
      // On iOS a gliding list can claim the touch as soon as it lands on
      // the shared header. Let the tap survive that pan, but reject drags
      // at the same distance as CFTOverlayTapGate.
      tabBarTapConfig: {
        requireToFail: pullPanGesture,
        ...(props.nativeHeaderScroll && tabBarPosition === 'top'
          ? { simultaneousWith: hostNativeGesture, maxDistance: 10 }
          : {}),
      },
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
      tabBarPosition,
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

  // Native detectors live outside the memoized content. Only the web
  // detectors need updated gesture objects when their configuration changes.
  const content = (
    <ContainerContent
      tabs={tabs}
      renderHeader={props.renderHeader}
      renderPinnedHeader={props.renderPinnedHeader}
      renderTabBar={props.renderTabBar}
      containerStyle={props.containerStyle}
      pinnedHeaderHeight={props.pinnedHeaderHeight}
      pinnedTotal={pinnedTotal}
      tabBarHeight={tabBarHeight}
      tabBarPosition={tabBarPosition}
      outerBottomBarsHeight={outerBottomBarsHeight}
      bottomInset={bottomInset}
      selectedIndex={selectedIndex}
      onTabPress={handleTabPress}
      onWebScrollStart={handleWebScrollStart}
      webScrollRef={webScrollRef}
      onContainerLayout={handleContainerLayout}
      onPinnedHeaderHeight={setMeasuredPinnedTotal}
      onHeaderHeight={handleHeaderHeight}
      refreshStates={refreshStates}
      pagerGestures={IS_WEB ? pagerGestures : undefined}
      verticalGesture={IS_WEB ? pullPanGesture : undefined}
      layoutWidth={layoutWidth}
      pagerTranslateX={translateX}
      nativePaging={nativePaging}
      nativeHeaderScroll={props.nativeHeaderScroll}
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
