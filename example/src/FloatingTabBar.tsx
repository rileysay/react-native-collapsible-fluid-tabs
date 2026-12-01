import {
  cloneElement,
  isValidElement,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Platform, StyleSheet, Text, View, type ViewProps } from 'react-native';
import {
  GestureDetector,
  VirtualGestureDetector,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type {
  TabBarRenderProps,
  TabConfig,
} from 'react-native-collapsible-fluid-tabs';
import type { IconProps } from 'reicon-react-native/createIcon';
import { colors } from './components';

const BAR_HEIGHT = 64;
const BAR_PADDING = 6;
const ICON_SIZE = 22;
/**
 * How far the bar sits from the bottom safe-area inset: 8 points into it, in
 * the room the home indicator leaves, but never closer than 16 points to the
 * bottom of the screen, which matters on phones with no inset.
 */
function floatOffset(safeAreaBottom: number) {
  return Math.max(safeAreaBottom - 8, 16) - safeAreaBottom;
}

/**
 * The room a container keeps for this bar, on top of the bottom safe-area
 * inset. Passed as `tabBarHeight`, it lets every list scroll clear of the bar.
 */
export function useFloatingTabBarHeight() {
  const { bottom } = useSafeAreaInsets();
  return BAR_HEIGHT + floatOffset(bottom);
}

// The container's own gesture detector is above the bar on iOS and Android,
// and a tab's tap joins it. On the web there is none, so each tab has its own.
const TapDetector =
  Platform.OS === 'web' ? GestureDetector : VirtualGestureDetector;

// The icon a tab was declared with, drawn for the state the tab is in.
function tabIcon(icon: ReactNode, selected: boolean) {
  if (!isValidElement<IconProps>(icon)) return icon;
  return cloneElement(icon, {
    'size': ICON_SIZE,
    'color': selected ? colors.ink : colors.muted,
    'weight': selected ? 'Filled' : 'Outline',
    'accessible': false,
    'aria-hidden': true,
  });
}

function FloatingTab({
  tab,
  index,
  selected,
  onTabPress,
}: {
  tab: TabConfig;
  index: number;
  selected: boolean;
  onTabPress: (index: number) => void;
}) {
  const label = tab.label ?? tab.name;
  const count =
    typeof tab.badge === 'boolean' || tab.badge == null ? null : tab.badge;
  // A tap, as on the tabs of the bars at the top. A Touchable is always a
  // button on the web, and stops answering presses when given the tab role.
  const tap = useTapGesture(
    useMemo(
      () => ({
        onActivate: () => {
          'worklet';
          scheduleOnRN(onTabPress, index);
        },
      }),
      [index, onTabPress]
    )
  );
  return (
    <TapDetector gesture={tap}>
      <View
        accessible
        accessibilityRole="tab"
        accessibilityLabel={count === null ? label : `${label}, ${count}`}
        accessibilityState={{ selected }}
        aria-selected={selected}
        onAccessibilityTap={() => onTabPress(index)}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'activate') onTabPress(index);
        }}
        {...(Platform.OS === 'web'
          ? {
              tabIndex: 0,
              onKeyDown: ((event) => {
                const key = event.nativeEvent.key;
                if (key === 'Enter' || key === ' ') {
                  event.preventDefault();
                  onTabPress(index);
                }
              }) satisfies NonNullable<ViewProps['onKeyDown']>,
            }
          : {})}
        style={s.tab}
      >
        <View>
          {tabIcon(tab.icon, selected)}
          {count !== null ? (
            <View style={s.badge}>
              <Text style={s.badgeText}>{count}</Text>
            </View>
          ) : tab.badge ? (
            <View style={s.badgeDot} />
          ) : null}
        </View>
        <Text numberOfLines={1} style={[s.label, selected && s.labelSelected]}>
          {label}
        </Text>
      </View>
    </TapDetector>
  );
}

/**
 * A floating pill of tabs for the bottom of the screen. Hand it to a container
 * drawn with `tabBarPosition="bottom"` through `renderTabBar`, and give the
 * container `tabBarHeight={useFloatingTabBarHeight()}`. Each tab shows the icon,
 * label and badge its `Tabs.Tab` was declared with.
 */
export function FloatingTabBar({
  tabs,
  activeIndex,
  pagerOffset,
  bottomInset,
  onTabPress,
}: TabBarRenderProps) {
  const count = tabs.length;
  const rowWidth = useSharedValue(0);
  // bottomInset can include bars of outer containers; the offset follows the
  // safe area alone.
  const { bottom: safeAreaBottom } = useSafeAreaInsets();

  // The tab shown as selected. It changes as soon as a swipe or a press picks
  // a page, before the page has arrived.
  const [selectedIndex, setSelectedIndex] = useState(0);
  useAnimatedReaction(
    () => Math.round(activeIndex.value),
    (current, previous) => {
      if (current !== previous) scheduleOnRN(setSelectedIndex, current);
    }
  );

  // The highlight follows a swipe by moving, and nothing else. Its width is a
  // share of the row that layout works out once; an animated width would lay
  // the bar out again on every frame of the swipe.
  const highlight = useAnimatedStyle(() => ({
    transform: [{ translateX: (pagerOffset.value * rowWidth.value) / count }],
  }));

  return (
    <View
      pointerEvents="box-none"
      style={[
        s.dock,
        { paddingBottom: bottomInset + floatOffset(safeAreaBottom) },
      ]}
    >
      <View style={s.bar}>
        <View
          accessibilityRole="tablist"
          style={s.row}
          onLayout={(event) => {
            rowWidth.value = event.nativeEvent.layout.width;
          }}
        >
          <Animated.View
            pointerEvents="none"
            style={[s.highlightSlot, { width: `${100 / count}%` }, highlight]}
          >
            <View style={s.highlight} />
          </Animated.View>
          {tabs.map((tab, i) => (
            <FloatingTab
              key={tab.name}
              tab={tab}
              index={i}
              selected={selectedIndex === i}
              onTabPress={onTabPress}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  dock: { alignItems: 'center', paddingHorizontal: 16 },
  bar: {
    width: '100%',
    maxWidth: 420,
    height: BAR_HEIGHT,
    padding: BAR_PADDING,
    borderRadius: BAR_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: '#fff',
    boxShadow: '0 8px 24px rgba(23, 35, 33, 0.16)',
  },
  row: { flex: 1, flexDirection: 'row' },
  highlightSlot: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  highlight: {
    flex: 1,
    borderRadius: BAR_HEIGHT / 2,
    backgroundColor: colors.selected,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: colors.muted,
  },
  labelSelected: { color: colors.ink },
  badge: {
    position: 'absolute',
    top: -5,
    left: ICON_SIZE - 8,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#c46269',
  },
  badgeText: { fontSize: 10, lineHeight: 13, fontWeight: '700', color: '#fff' },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#c46269',
  },
});
