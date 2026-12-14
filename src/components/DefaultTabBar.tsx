import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, {
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  useReducedMotion,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { TabsContext } from '../context';
import { collapseTranslateY, getHeaderScrollOffset } from '../utils/paging';
import type { TabBarRenderProps } from '../types';
import { TabButtons, type TabButtonsProps } from './TabButtons';

/** Color overrides for {@link DefaultTabBarProps.colors}. */
export interface DefaultTabBarColors {
  /** Background of the tab bar. */
  background?: string;
  /** Track color behind the pill. */
  trackBackground?: string;
  /** Color of the moving pill behind the active tab. */
  pillBackground?: string;
  /** Tint supplied to icon elements through both `color` and `tintColor`. */
  iconTint?: string;
  /** Color used for label text. */
  labelColor?: string;
  /** Background of the tab badge bubble/dot. */
  badgeBackground?: string;
  /** Color of the badge count text. */
  badgeText?: string;
}

/**
 * Props for {@link DefaultTabBar}, including state supplied by the container.
 * `tabBarPosition` and `bottomInset` may be left out when the bar is rendered
 * with props that did not come from a container: it is then drawn as a bar
 * at the top.
 */
export interface DefaultTabBarProps
  extends
    Omit<TabBarRenderProps, 'tabBarPosition' | 'bottomInset'>,
    Partial<Pick<TabBarRenderProps, 'tabBarPosition' | 'bottomInset'>> {
  /** Overrides for the default light tab-bar palette. */
  colors?: DefaultTabBarColors;
  /** Side padding inside the pill container. Default 16. */
  sidePadding?: number;
  /**
   * Minimum width an equal-width tab may shrink to before the bar switches to
   * its horizontally scrollable, content-width layout. Default 88.
   * Only consulted when `scrollable` is `'auto'`.
   */
  minTabWidth?: number;
  /**
   * Layout mode. `'auto'` (default) uses an equal-width pill when the tabs fit
   * and a scrollable content-width pill when they'd be narrower than
   * `minTabWidth`. `true` forces the scrollable layout; `false` forces
   * equal-width (tabs may get cramped).
   */
  scrollable?: 'auto' | boolean;
}

const DEFAULT_COLORS: Required<DefaultTabBarColors> = {
  background: '#ffffff',
  trackBackground: 'rgba(120, 120, 128, 0.16)',
  pillBackground: '#ffffff',
  iconTint: '#1c1c1e',
  labelColor: '#1c1c1e',
  badgeBackground: '#ff3b30',
  badgeText: '#ffffff',
};

// Inner padding of the pill track (px). The moving pill is offset by this and
// each tab slot's width subtracts it from both sides — derive both from this one
// constant so the pill stays aligned if the padding ever changes.
const PILL_PADDING = 3;

const AnimatedScrollView = Animated.createAnimatedComponent(ScrollView);

/**
 * Pill tab bar that follows paging and, at the top, header collapse; accepts
 * the container's renderTabBar props. With `tabBarPosition="bottom"` it stays
 * put above the bottom safe-area inset, which its background fills.
 */
export function DefaultTabBar(props: DefaultTabBarProps) {
  const {
    tabs,
    scrollY,
    perPageScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    tabCount,
    headerHeight,
    activeIndex,
    pagerOffset,
    pillWidth,
    tabBarHeight,
    tabBarPosition = 'top',
    topInset,
    bottomInset = 0,
    pinnedHeaderHeight,
    minHeaderHeight,
    pullDownBehavior,
    onTabPress,
    colors,
    sidePadding = 16,
    minTabWidth = 88,
    scrollable = 'auto',
  } = props;

  const { width: screenWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = React.useState<number>();
  // Nullable on purpose: the default bar can be rendered through a custom
  // renderTabBar wrapper, but the pull relation only exists inside a
  // Tabs.Container.
  const tabBarTapConfig = React.useContext(TabsContext)?.tabBarTapConfig;
  const palette = { ...DEFAULT_COLORS, ...colors };
  const topOffset = pinnedHeaderHeight + topInset;
  const stretch = pullDownBehavior === 'stretch';
  const containerWidth = Math.max(
    0,
    (measuredWidth ?? screenWidth) - sidePadding * 2
  );

  // 'auto': equal-width pill when tabs fit; scrollable content-width pill when
  // equal slices would be narrower than minTabWidth. true/false force the mode.
  const isScrollable =
    scrollable === 'auto'
      ? containerWidth / tabs.length < minTabWidth
      : scrollable;

  // Mirror the active page into JS state so each tab can report its
  // accessibilityState. Only fires on whole-page changes, not per frame.
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  useAnimatedReaction(
    () => {
      'worklet';
      return Math.round(activeIndex.value);
    },
    (curr, prev) => {
      'worklet';
      if (curr !== prev) scheduleOnRN(setSelectedIndex, curr);
    }
  );

  // The bar's position is a value of its own. Once the header above it has
  // collapsed as far as it goes it stops changing, and the style is left alone
  // for the rest of the scroll. At the bottom the bar does not move with the
  // header: nothing of the scroll is read, so nothing runs as a list scrolls.
  const atBottom = tabBarPosition === 'bottom';
  const wrapY = useDerivedValue(() => {
    'worklet';
    if (atBottom) return 0;
    const offset = getHeaderScrollOffset(
      activeIndex.value,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex?.value ?? -1,
      scrollToTopOffset?.value ?? 0
    );
    const h = headerHeight.value;
    return h + collapseTranslateY(offset, h, stretch, minHeaderHeight);
  });
  const wrapStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ translateY: wrapY.value }] };
  });

  const shared = {
    tabs,
    pagerOffset,
    containerWidth,
    selectedIndex,
    onTabPress,
    colors: palette,
    tabBarTapConfig,
  };

  return (
    <Animated.View
      onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}
      style={
        atBottom
          ? [
              styles.wrapBottom,
              {
                // The bar itself sits above the inset; its background runs on
                // down to the edge behind it.
                height: tabBarHeight + bottomInset,
                paddingBottom: bottomInset,
                backgroundColor: palette.background,
              },
            ]
          : [
              styles.wrap,
              {
                top: topOffset,
                height: tabBarHeight,
                backgroundColor: palette.background,
              },
              wrapStyle,
            ]
      }
    >
      {isScrollable ? (
        <ScrollableBar {...shared} activeIndex={activeIndex} />
      ) : (
        <FitBar {...shared} pillWidth={pillWidth} />
      )}
    </Animated.View>
  );
}

type BarProps = TabButtonsProps & { containerWidth: number };

/** Equal-width pill bar, used when all tabs fit at minTabWidth or wider. */
function FitBar({
  containerWidth,
  pillWidth,
  ...buttons
}: BarProps & Pick<TabBarRenderProps, 'pillWidth'>) {
  const { tabs, pagerOffset, colors } = buttons;
  const tabCount = tabs.length;
  const pillStyle = useAnimatedStyle(() => {
    'worklet';
    const maxOffset = (tabCount - 1) * pillWidth.value;
    const clampedX = Math.max(
      0,
      Math.min(pagerOffset.value * pillWidth.value, maxOffset)
    );
    return {
      transform: [{ translateX: PILL_PADDING + clampedX }],
    };
  });
  // The width is a style of its own, which only runs when the width changes.
  // In the style above it would send every frame of the slide through a layout
  // pass. The colour does not animate, so it is an ordinary style below.
  const pillWidthStyle = useAnimatedStyle(() => {
    'worklet';
    return { width: pillWidth.value };
  });

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.pillContainer,
        { width: containerWidth, backgroundColor: colors.trackBackground },
      ]}
      onLayout={(e) => {
        pillWidth.value =
          (e.nativeEvent.layout.width - PILL_PADDING * 2) / tabCount;
      }}
    >
      <Animated.View
        style={[
          styles.pill,
          { backgroundColor: colors.pillBackground },
          pillWidthStyle,
          pillStyle,
        ]}
      />
      <TabButtons {...buttons} />
    </View>
  );
}

type TabLayout = { x: number; width: number };

/** Content-width, horizontally scrollable pill bar for many/long tabs. */
function ScrollableBar({
  activeIndex,
  containerWidth,
  ...buttons
}: BarProps & Pick<TabBarRenderProps, 'activeIndex'>) {
  const { tabs, pagerOffset, colors, tabBarTapConfig } = buttons;
  const tabCount = tabs.length;
  const scrollRef = useAnimatedRef<ScrollView>();
  const reduceMotion = useReducedMotion();
  // Measured { x, width } for each tab, in content coordinates — drives the
  // variable-width pill and the auto-scroll centering.
  const tabLayouts = useSharedValue<TabLayout[]>([]);
  const layoutsRef = React.useRef<TabLayout[]>([]);

  const setLayout = (index: number, x: number, width: number) => {
    layoutsRef.current[index] = { x, width };
    // Reassign so the worklet sees a new reference once all tabs are in.
    if (layoutsRef.current.filter(Boolean).length === tabCount) {
      tabLayouts.value = layoutsRef.current.slice();
    }
  };

  const pillStyle = useAnimatedStyle(() => {
    'worklet';
    const layouts = tabLayouts.value;
    if (layouts.length < tabCount) {
      return { opacity: 0, width: 0, transform: [{ translateX: 0 }] };
    }
    const offset = Math.max(0, Math.min(pagerOffset.value, tabCount - 1));
    const i = Math.floor(offset);
    const f = offset - i;
    const a = layouts[i]!;
    const b = layouts[Math.min(i + 1, tabCount - 1)]!;
    return {
      opacity: 1,
      width: a.width + (b.width - a.width) * f,
      transform: [{ translateX: a.x + (b.x - a.x) * f }],
    };
  });

  // Centre the tab when navigation selects a target, before the pager settles.
  useAnimatedReaction(
    () => {
      'worklet';
      return {
        index: Math.round(activeIndex.value),
        layouts: tabLayouts.value,
      };
    },
    ({ index: i, layouts }, previous) => {
      'worklet';
      if (layouts.length < tabCount) return;
      const tab = layouts[Math.max(0, Math.min(i, tabCount - 1))]!;
      const target = tab.x + tab.width / 2 - containerWidth / 2;
      scrollTo(
        scrollRef,
        Math.max(0, target),
        0,
        !reduceMotion && previous !== null
      );
    }
  );

  return (
    <AnimatedScrollView
      ref={scrollRef}
      horizontal
      requireToFail={tabBarTapConfig?.requireToFail}
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      style={[
        styles.scrollBar,
        { maxWidth: containerWidth, backgroundColor: colors.trackBackground },
      ]}
      contentContainerStyle={styles.scrollContent}
    >
      <Animated.View
        style={[
          styles.pill,
          { backgroundColor: colors.pillBackground },
          pillStyle,
        ]}
      />
      <TabButtons {...buttons} onMeasure={setLayout} />
    </AnimatedScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // In the container's bottom slot, which already pins it to the bottom edge.
  wrapBottom: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillContainer: {
    flexDirection: 'row',
    borderRadius: 100,
    padding: PILL_PADDING,
  },
  scrollBar: {
    borderRadius: 100,
    flexGrow: 0,
  },
  scrollContent: {
    flexDirection: 'row',
    padding: PILL_PADDING,
  },
  pill: {
    position: 'absolute',
    top: PILL_PADDING,
    bottom: PILL_PADDING,
    left: 0,
    borderRadius: 100,
    // CSS box shadow (new-architecture RN + react-native-web) renders on both
    // platforms — the old shadow* keys were iOS-only, leaving Android flat.
    boxShadow: '0 1px 4px rgba(0, 0, 0, 0.1)',
  },
});
