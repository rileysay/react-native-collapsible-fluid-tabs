import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  type DerivedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { TabIndexContext, useTabsContext } from '../context';
import type { ExtractedTab } from '../utils/children';
import { PULL_HOLD_OFFSET, type RefreshTabState } from '../utils/refresh';
import { NativeChromeContext, type ChromeValue } from './NativeChrome';
import { useSingleHeader } from './SingleHeader';
import type { usePagerGestures } from './usePagerGestures';

const IS_WEB = Platform.OS === 'web';

/** Reports a laid-out height, once the view has a width to be laid out in. */
function reportHeight(onHeight: (height: number) => void) {
  return (e: LayoutChangeEvent) => {
    if (e.nativeEvent.layout.width > 0) onHeight(e.nativeEvent.layout.height);
  };
}

/** Only Android stretch mode needs a custom refresh indicator. */
export function PullIndicator({
  top,
  distance,
  refreshStates,
}: {
  top: number;
  distance: DerivedValue<number>;
  refreshStates: SharedValue<RefreshTabState[]>;
}) {
  const { activeIndex } = useTabsContext();
  const style = useAnimatedStyle(() => {
    'worklet';
    const reveal = interpolate(
      distance.value,
      [0, PULL_HOLD_OFFSET],
      [0, 1],
      'clamp'
    );
    const refresh = refreshStates.value[activeIndex.value];
    return {
      opacity:
        refresh?.canRefresh || refresh?.refreshing || refresh?.pending
          ? reveal
          : 0,
      transform: [{ scale: 0.6 + 0.4 * reveal }],
    };
  });
  return (
    <Animated.View
      style={[styles.pullIndicator, { top }, style]}
      pointerEvents="none"
    >
      <ActivityIndicator size="small" />
    </Animated.View>
  );
}

/** The pinned header, at a given height, or measured when none is given. */
export function PinnedHeaderSlot({
  height,
  onHeight,
  children,
}: {
  height: number | undefined;
  onHeight: (height: number) => void;
  children: ReactNode;
}) {
  return (
    <View
      style={[styles.pinnedHeader, height != null ? { height } : null]}
      pointerEvents="box-none"
      onLayout={height == null ? reportHeight(onHeight) : undefined}
    >
      {children}
    </View>
  );
}

/** The collapsible header, below the pinned one, moved by `style` as it collapses. */
export function CollapsibleHeaderSlot({
  top,
  style,
  onHeight,
  children,
}: {
  top: number;
  style: ReturnType<typeof useAnimatedStyle>;
  onHeight: (height: number) => void;
  children: ReactNode;
}) {
  return (
    <Animated.View
      style={[styles.collapsibleHeader, { top }, style]}
      pointerEvents="box-none"
      onLayout={reportHeight(onHeight)}
    >
      {children}
    </Animated.View>
  );
}

/** The slot for a tab bar at the top, over the pages with the rest of the chrome. */
export function TopTabBarSlot({ children }: { children: ReactNode }) {
  // CFTScrollCoordinator recognizes the slot even for custom renderTabBar
  // children, whose position can change while the list is decelerating.
  const hosted = useSingleHeader();
  return (
    <View
      nativeID={hosted ? 'CFTTopTabBar' : undefined}
      style={styles.tabBarSlot}
      pointerEvents="box-none"
    >
      {children}
    </View>
  );
}

/** The slot for a tab bar at the bottom, drawn once over the bottom of the pages. */
export function BottomTabBarSlot({
  outerBottomBarsHeight,
  children,
}: {
  outerBottomBarsHeight: number;
  children: ReactNode;
}) {
  return (
    <View
      style={
        // Above the bars of the pagers this one sits in, which are drawn
        // over the bottom of its pages too.
        outerBottomBarsHeight > 0
          ? [styles.bottomTabBarSlot, { bottom: outerBottomBarsHeight }]
          : styles.bottomTabBarSlot
      }
      pointerEvents="box-none"
    >
      {children}
    </View>
  );
}

/** One page of the pager row. Only the selected page is exposed to assistive tech. */
export function PagerPage({
  index,
  width,
  selected,
  rendered,
  onWebScrollStart,
  children,
}: {
  index: number;
  width: number;
  selected: boolean;
  rendered: boolean;
  onWebScrollStart: (index: number) => void;
  children: ReactNode;
}) {
  return (
    <View
      style={[styles.page, { width }]}
      collapsable={false}
      accessibilityElementsHidden={!selected}
      importantForAccessibility={selected ? 'auto' : 'no-hide-descendants'}
      {...(IS_WEB
        ? {
            'aria-hidden': !selected,
            'inert': !selected,
            'dataSet': { fluidTabsPage: String(index) },
            // RN Web does not synthesize onScrollBeginDrag. Cancel on
            // user input, since programmatic scroll events are ambiguous.
            'onPointerDown': () => onWebScrollStart(index),
          }
        : null)}
    >
      {rendered ? (
        <TabIndexContext.Provider value={index}>
          {children}
        </TabIndexContext.Provider>
      ) : null}
    </View>
  );
}

/** The row of pages, moved by `style`, under the pager gestures when there are any. */
export function PagerHost({
  tabs,
  width,
  style,
  selectedIndex,
  lazy,
  mountedTabIndices,
  onWebScrollStart,
  nativeChrome,
  gesture,
}: {
  tabs: ExtractedTab[];
  width: number;
  style: ReturnType<typeof useAnimatedStyle>;
  selectedIndex: number;
  lazy: boolean | undefined;
  mountedTabIndices: Set<number>;
  onWebScrollStart: (index: number) => void;
  nativeChrome: ChromeValue | null;
  gesture: ReturnType<typeof usePagerGestures>['pagerGestures'] | undefined;
}) {
  const host = (
    <NativeChromeContext.Provider value={nativeChrome}>
      <View style={styles.pagerHost}>
        <Animated.View
          style={[styles.pager, { width: width * tabs.length }, style]}
        >
          {tabs.map((tab, index) => (
            <PagerPage
              key={tab.config.name}
              index={index}
              width={width}
              selected={index === selectedIndex}
              rendered={!lazy || mountedTabIndices.has(index)}
              onWebScrollStart={onWebScrollStart}
            >
              {tab.children}
            </PagerPage>
          ))}
        </Animated.View>
      </View>
    </NativeChromeContext.Provider>
  );
  if (!gesture) return host;
  return (
    <GestureDetector gesture={gesture} touchAction="pan-y">
      {host}
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  pinnedHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    // Keep the pinned layer above elevated native children on Android.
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
  page: { height: '100%', overflow: 'hidden' },
  pagerHost: { flex: 1, overflow: 'hidden' },
  // direction:'ltr' pins the pager row so the manual translateX math stays
  // valid under RTL locales (RN otherwise auto-flips row layout). It is a
  // valid Yoga style on native, but react-native-web rejects `direction` as a
  // style prop, so apply it on native only — web is LTR by default.
  pager: {
    flexDirection: 'row',
    flex: 1,
    ...(IS_WEB ? null : { direction: 'ltr' as const }),
  },
});
