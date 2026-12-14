import React, { useCallback, useMemo, type ReactNode } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import {
  GestureDetector,
  VirtualGestureDetector,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type {
  InternalTabsContextValue,
  TabBarRenderProps,
  TabConfig,
} from '../types';
import type { DefaultTabBarColors } from './DefaultTabBar';

// Tab labels fade from fully opaque (active) to TAB_INACTIVE_OPACITY as the page
// moves TAB_FADE_DISTANCE (in fractional pages) away from that tab.
const TAB_INACTIVE_OPACITY = 0.4;
const TAB_FADE_DISTANCE = 0.5;
const TabGestureDetector =
  Platform.OS === 'web' ? GestureDetector : VirtualGestureDetector;

export type TabButtonsProps = Pick<
  TabBarRenderProps,
  'tabs' | 'pagerOffset' | 'onTabPress'
> & {
  selectedIndex: number;
  colors: Required<DefaultTabBarColors>;
  tabBarTapConfig?: InternalTabsContextValue['tabBarTapConfig'];
  /** The scrollable bar measures each button at its natural width. */
  onMeasure?: (index: number, x: number, width: number) => void;
};

export function TabButtons({ tabs, selectedIndex, ...props }: TabButtonsProps) {
  return tabs.map((tab, index) => (
    <TabButton
      key={tab.name}
      {...props}
      index={index}
      tab={tab}
      selected={index === selectedIndex}
    />
  ));
}

type TabButtonProps = Omit<TabButtonsProps, 'tabs' | 'selectedIndex'> & {
  index: number;
  tab: TabConfig;
  selected: boolean;
};

function TabButton({
  index,
  tab,
  pagerOffset,
  colors,
  selected,
  onTabPress,
  onMeasure,
  tabBarTapConfig,
}: TabButtonProps) {
  const onPress = useCallback(() => onTabPress(index), [index, onTabPress]);
  const label = tab.label || (tab.icon == null ? tab.name : undefined);
  const animStyle = useAnimatedStyle(() => {
    'worklet';
    const distance = Math.abs(pagerOffset.value - index);
    const opacity =
      distance < TAB_FADE_DISTANCE
        ? interpolate(
            distance,
            [0, TAB_FADE_DISTANCE],
            [1, TAB_INACTIVE_OPACITY],
            Extrapolation.CLAMP
          )
        : TAB_INACTIVE_OPACITY;
    return { opacity };
  });

  // A stationary release selects the tab. A vertical drag owns the entire
  // touch once it activates, including reversals; it must not also tap a tab.
  const tap = useTapGesture(
    useMemo(
      () => ({
        ...tabBarTapConfig,
        onActivate: () => {
          'worklet';
          scheduleOnRN(onPress);
        },
      }),
      [onPress, tabBarTapConfig]
    )
  );

  const handleLayout = onMeasure
    ? (e: LayoutChangeEvent) => {
        const { x, width } = e.nativeEvent.layout;
        onMeasure(index, x, width);
      }
    : undefined;

  return (
    <TabGestureDetector gesture={tap}>
      <View
        style={[styles.tabButton, onMeasure ? styles.scroll : styles.fit]}
        onLayout={handleLayout}
        accessible
        focusable={Platform.OS === 'web'}
        accessibilityRole="tab"
        accessibilityState={{ selected }}
        aria-selected={selected}
        accessibilityLabel={tab.label || tab.name}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityTap={onPress}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'activate') onPress();
        }}
      >
        <Animated.View style={[styles.tabButtonInner, animStyle]}>
          {renderIcon(tab.icon, colors.iconTint)}
          {label ? (
            <Text
              style={[styles.label, { color: colors.labelColor }]}
              numberOfLines={1}
            >
              {label}
            </Text>
          ) : null}
          {renderBadge(tab.badge, colors)}
        </Animated.View>
      </View>
    </TabGestureDetector>
  );
}

function renderIcon(icon: ReactNode, tintColor: string): ReactNode {
  if (!React.isValidElement<{ tintColor?: string; color?: string }>(icon)) {
    return icon;
  }
  return React.cloneElement(icon, { tintColor, color: tintColor });
}

function renderBadge(
  badge: TabConfig['badge'],
  colors: Required<DefaultTabBarColors>
) {
  if (badge == null || badge === false) return null;
  const backgroundColor = colors.badgeBackground;
  if (badge === true)
    return <View style={[styles.badgeDot, { backgroundColor }]} />;
  return (
    <View style={[styles.badge, { backgroundColor }]}>
      <Text style={[styles.badgeLabel, { color: colors.badgeText }]}>
        {String(badge)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tabButton: {
    minHeight: 48,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fit: { flex: 1 },
  scroll: { paddingHorizontal: 18 },
  tabButtonInner: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
  },
  badge: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  badgeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
