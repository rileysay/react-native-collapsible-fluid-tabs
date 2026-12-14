import {
  forwardRef,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ComponentRef,
  type Ref,
} from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  InterceptingGestureDetector,
} from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  type DerivedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { TabIndexContext, TabsContext } from '../context';
import { extractTabs, type ExtractedTab } from '../utils/children';
import { PULL_HOLD_OFFSET, type RefreshTabState } from '../utils/refresh';
import {
  clampTabIndex,
  collapseTranslateY,
  getHeaderScrollOffset,
} from '../utils/paging';
import type {
  ContainerProps,
  InternalTabsContextValue,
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
import { useWebWheelScroll } from './useWebWheelScroll';
import { useContainerLayout } from './useContainerLayout';
import { usePagerMotion } from './usePagerMotion';
import { usePagerListState } from './usePagerListState';
import { useTabNavigation } from './useTabNavigation';
import { usePagerGestures } from './usePagerGestures';
import { useRefreshState } from './useRefreshState';

const IS_WEB = Platform.OS === 'web';
const IS_ANDROID = Platform.OS === 'android';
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
            key={tab.config.name}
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
    renderHeader,
    renderPinnedHeader,
    renderTabBar,
    containerStyle,
    pinnedHeaderHeight,
    nativeHeaderScroll,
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
      lazy={lazy ?? false}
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
