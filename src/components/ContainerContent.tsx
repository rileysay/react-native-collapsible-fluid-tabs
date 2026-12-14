import { memo, type ComponentRef, type Ref } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';

import { useTabsContext } from '../context';
import type {
  ContainerProps,
  TabBarPosition,
  TabBarRenderProps,
} from '../types';
import type { ExtractedTab } from '../utils/children';
import type { RefreshTabState } from '../utils/refresh';
import {
  BottomTabBarSlot,
  CollapsibleHeaderSlot,
  PagerHost,
  PinnedHeaderSlot,
  PullIndicator,
  TopTabBarSlot,
} from './ContainerSlots';
import { DefaultTabBar } from './DefaultTabBar';
import {
  InitialLayoutContext,
  InitialLayoutReadyContext,
  useInitialLayout,
} from './InitialLayout';
import { SingleHeaderHost } from './SingleHeader';
import { useContainerAnimatedStyles } from './useContainerAnimatedStyles';
import type { usePagerGestures } from './usePagerGestures';

type Gestures = ReturnType<typeof usePagerGestures>;
interface ContainerContentProps extends Pick<
  ContainerProps,
  | 'renderHeader'
  | 'renderPinnedHeader'
  | 'renderTabBar'
  | 'containerStyle'
  | 'pinnedHeaderHeight'
  | 'lazy'
> {
  tabs: ExtractedTab[];
  pinnedTotal: number;
  tabBarHeight: number;
  tabBarPosition: TabBarPosition;
  outerBottomBarsHeight: number;
  bottomInset: number;
  selectedIndex: number;
  onTabPress: (index: number) => void;
  onWebScrollStart: (index: number) => void;
  webScrollRef: Ref<ComponentRef<typeof View>> | undefined;
  onContainerLayout: (width: number, height: number) => void;
  onPinnedHeaderHeight: (height: number) => void;
  onHeaderHeight: (height: number) => void;
  pagerGestures?: Gestures['pagerGestures'];
  verticalGesture?: Gestures['pullPanGesture'];
  layoutWidth: number;
  pagerTranslateX: SharedValue<number>;
  nativePaging: SharedValue<boolean>;
  nativeHeaderScroll: boolean;
  mountedTabIndices: Set<number>;
  refreshStates: SharedValue<RefreshTabState[]>;
}

/** Keeps the container invisible and out of reach until its first layout settles. */
function hiddenUntilReady(
  ready: boolean,
  containerStyle: ContainerProps['containerStyle']
) {
  return {
    style: [styles.container, containerStyle, !ready && styles.hidden],
    pointerEvents: ready ? 'auto' : 'none',
    accessibilityElementsHidden: !ready,
    importantForAccessibility: ready ? 'auto' : 'no-hide-descendants',
  } as const;
}

export const ContainerContent = memo(function ContainerContentInner({
  tabs,
  renderHeader,
  renderPinnedHeader,
  renderTabBar,
  containerStyle,
  pinnedHeaderHeight,
  pinnedTotal,
  tabBarHeight,
  tabBarPosition,
  outerBottomBarsHeight,
  bottomInset,
  selectedIndex,
  onTabPress,
  onWebScrollStart,
  webScrollRef,
  onContainerLayout,
  onPinnedHeaderHeight,
  onHeaderHeight,
  pagerGestures,
  verticalGesture,
  layoutWidth,
  pagerTranslateX,
  nativePaging,
  nativeHeaderScroll,
  lazy,
  mountedTabIndices,
  refreshStates,
}: ContainerContentProps) {
  const context = useTabsContext();
  const {
    scrollY,
    perPageScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    headerHeight,
    activeIndex,
    pagerOffset,
    pillWidth,
    topInset,
    minHeaderHeight,
    pullDownBehavior,
    usesCustomPull,
    pinnedHeaderHeight: resolvedPinnedHeaderHeight,
    tabBarHeight: topTabBarHeight,
  } = context;
  const tabCount = tabs.length;
  const { pagerPullY, pagerStyle, collapsibleHeaderStyle } =
    useContainerAnimatedStyles(context, pagerTranslateX);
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
    pullDownBehavior,
    onTabPress,
  };
  const headerProps = {
    scrollY,
    headerHeight,
    topInset,
    pinnedHeaderHeight: resolvedPinnedHeaderHeight,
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
        <PinnedHeaderSlot
          height={pinnedHeaderHeight != null ? pinnedTotal : undefined}
          onHeight={(height) => {
            onPinnedHeaderHeight(height);
            recordPinned(height);
          }}
        >
          {renderPinnedHeader(headerProps)}
        </PinnedHeaderSlot>
      ) : null}

      {renderHeader ? (
        <CollapsibleHeaderSlot
          top={pinnedTotal}
          style={collapsibleHeaderStyle}
          onHeight={(height) => {
            onHeaderHeight(height);
            recordHeader(height);
          }}
        >
          {renderHeader(headerProps)}
        </CollapsibleHeaderSlot>
      ) : null}

      {usesCustomPull ? (
        <PullIndicator
          top={pinnedTotal + 12}
          distance={pagerPullY}
          refreshStates={refreshStates}
        />
      ) : null}

      {tabBarAtBottom ? null : <TopTabBarSlot>{tabBarNode}</TopTabBarSlot>}
    </>
  );

  const hostedChrome = verticalGesture ? (
    <GestureDetector gesture={verticalGesture} touchAction="pan-x">
      <View style={styles.webChrome} pointerEvents="box-none">
        {chrome}
      </View>
    </GestureDetector>
  ) : Platform.OS === 'ios' && !nativeHeaderScroll ? null : (
    chrome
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
          {...hiddenUntilReady(initialLayoutReady, containerStyle)}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            onContainerLayout(width, height);
            recordViewport(width, height);
          }}
          // A bottom bar is no part of the header, so it is kept out of the
          // native host, where a drag on it would scroll the active list.
          outsideHost={
            tabBarAtBottom ? (
              <BottomTabBarSlot outerBottomBarsHeight={outerBottomBarsHeight}>
                {tabBarNode}
              </BottomTabBarSlot>
            ) : null
          }
        >
          {hostedChrome}
          <PagerHost
            tabs={tabs}
            width={layoutWidth}
            style={pagerStyle}
            selectedIndex={selectedIndex}
            lazy={lazy}
            mountedTabIndices={mountedTabIndices}
            onWebScrollStart={onWebScrollStart}
            // With nativeHeaderScroll the native host keeps a single chrome
            // above the pager. Without it, iOS hosts the chrome inside each
            // page's scroll view.
            nativeChrome={
              nativeHeaderScroll
                ? null
                : { chrome, width: layoutWidth, pagerTranslateX }
            }
            gesture={pagerGestures}
          />
        </SingleHeaderHost>
      </InitialLayoutReadyContext.Provider>
    </InitialLayoutContext.Provider>
  );
});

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
});
