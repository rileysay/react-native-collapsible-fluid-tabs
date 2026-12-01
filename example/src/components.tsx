import { useMemo, useState, type ReactNode } from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
  type ViewProps,
} from 'react-native';
import {
  GestureDetector,
  Touchable,
  VirtualGestureDetector,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  type DerivedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  useCollapsibleHeader,
  useTabsContext,
  type TabBarRenderProps,
} from 'react-native-collapsible-fluid-tabs';
import ArrowLeft from 'reicon-react-native/icons/ArrowLeft';
import ClapperboardPlay from 'reicon-react-native/icons/ClapperboardPlay';
import DocumentText from 'reicon-react-native/icons/DocumentText';
import Grid from 'reicon-react-native/icons/Grid';
import Heart from 'reicon-react-native/icons/Heart';
import MessageCircle from 'reicon-react-native/icons/MessageCircle';
import UserSquare from 'reicon-react-native/icons/UserSquare';
import { PHOTOS } from './demo';

export const colors = {
  ink: '#172321',
  muted: '#67736e',
  paper: '#f5f4ef',
  line: '#e4e8e5',
  selected: '#e0e1e6',
};

export function Button({
  children,
  label,
  onPress,
  style,
  dark = false,
  disabled = false,
  selected,
}: {
  children: ReactNode;
  label?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  dark?: boolean;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Touchable
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      aria-pressed={selected}
      disabled={disabled}
      onPress={onPress}
      onAccessibilityTap={disabled ? undefined : onPress}
      {...(Platform.OS === 'web'
        ? {
            onKeyDown: ((event) => {
              if (
                !disabled &&
                (event.nativeEvent.key === 'Enter' ||
                  event.nativeEvent.key === ' ')
              ) {
                event.preventDefault();
                onPress();
              }
            }) satisfies NonNullable<ViewProps['onKeyDown']>,
          }
        : {})}
      activeOpacity={0.65}
      style={[s.button, dark && s.darkButton, style, disabled && s.disabled]}
    >
      {typeof children === 'string' ? (
        <Text style={[s.buttonText, dark && s.lightText]}>{children}</Text>
      ) : (
        children
      )}
    </Touchable>
  );
}

export function BackButton({
  onPress,
  light = false,
}: {
  onPress: () => void;
  light?: boolean;
}) {
  return (
    <Button label="Back to examples" onPress={onPress} style={s.back}>
      <ArrowLeft
        size={24}
        color={light ? '#fff' : colors.ink}
        accessible={false}
        aria-hidden
      />
    </Button>
  );
}

export function Avatar({
  size = 44,
  ring = false,
}: {
  size?: number;
  ring?: boolean;
}) {
  return (
    <View
      style={[
        s.avatarBorder,
        { width: size, height: size, borderRadius: size / 2 },
        ring && s.storyRing,
      ]}
    >
      <Image
        source={PHOTOS[0]!.source}
        style={[s.avatarImage, { borderRadius: size / 2 }]}
        accessibilityLabel="Rowan’s ocean profile photo"
      />
    </View>
  );
}

const iconStyle = { opacity: 0.45 };

export function GridIcon({ active = true }: { active?: boolean }) {
  return (
    <Grid
      accessible={false}
      aria-hidden
      size={24}
      color={colors.ink}
      weight={active ? 'Filled' : 'Outline'}
      style={active ? undefined : iconStyle}
    />
  );
}

export function ReelsIcon({ active = true }: { active?: boolean }) {
  return (
    <ClapperboardPlay
      accessible={false}
      aria-hidden
      size={24}
      color={colors.ink}
      weight={active ? 'Filled' : 'Outline'}
      style={active ? undefined : iconStyle}
    />
  );
}

export function TaggedIcon({ active = true }: { active?: boolean }) {
  return (
    <UserSquare
      accessible={false}
      aria-hidden
      size={24}
      color={colors.ink}
      weight={active ? 'Filled' : 'Outline'}
      style={active ? undefined : iconStyle}
    />
  );
}

const TapDetector =
  Platform.OS === 'web' ? GestureDetector : VirtualGestureDetector;

function ProfileTab({
  index,
  selected,
  label,
  style,
  children,
  onTabPress,
}: {
  index: number;
  selected: boolean;
  label: string;
  style?: StyleProp<ViewStyle>;
  /** What the tab shows. Without any, it writes its label. */
  children?: ReactNode;
  onTabPress: (index: number) => void;
}) {
  const { pullPanGesture } = useTabsContext();
  const tap = useTapGesture(
    useMemo(
      () => ({
        requireToFail: pullPanGesture,
        onActivate: () => {
          'worklet';
          scheduleOnRN(onTabPress, index);
        },
      }),
      [index, onTabPress, pullPanGesture]
    )
  );
  return (
    <TapDetector gesture={tap} touchAction="pan-y">
      <View
        accessible
        accessibilityRole="tab"
        accessibilityLabel={label}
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
        style={[s.profileTab, style]}
      >
        {children ?? (
          <Text style={[s.tabText, selected && s.tabTextSelected]}>
            {label}
          </Text>
        )}
      </View>
    </TapDetector>
  );
}

type ProfileTabBarProps = TabBarRenderProps & {
  selectedIndex: number;
  variant: 'x' | 'instagram';
};

/** Where the bar sits as the header above it collapses or is pulled down. */
function useTabBarPosition({ pullDownBehavior }: TabBarRenderProps) {
  const { headerHeight, collapseProgress, scrollY, minHeaderHeight } =
    useCollapsibleHeader();
  return useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          headerHeight.value -
          collapseProgress.value *
            Math.max(0, headerHeight.value - minHeaderHeight) +
          (pullDownBehavior === 'stretch' ? Math.max(0, -scrollY.value) : 0),
      },
    ],
  }));
}

export function ProfileTabBar(props: ProfileTabBarProps) {
  return props.variant === 'x' ? (
    <XTabBar {...props} />
  ) : (
    <SlotTabBar {...props} />
  );
}

/** Equal slots, with a marker that slides from one to the next. */
function SlotTabBar({ selectedIndex, variant, ...props }: ProfileTabBarProps) {
  const {
    pinnedHeaderHeight,
    topInset,
    tabBarHeight,
    pagerOffset,
    tabs,
    onTabPress,
  } = props;
  const [width, setWidth] = useState(0);
  const wrap = useTabBarPosition(props);
  const marker = useAnimatedStyle(() => ({
    transform: [
      {
        translateX:
          (Math.max(0, Math.min(tabs.length - 1, pagerOffset.value)) * width) /
          tabs.length,
      },
    ],
  }));
  const icons =
    variant === 'instagram' ? [GridIcon, ReelsIcon, TaggedIcon] : undefined;
  return (
    <Animated.View
      testID="profile-tab-bar"
      accessibilityRole="tablist"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[
        s.tabBar,
        { top: pinnedHeaderHeight + topInset, height: tabBarHeight },
        wrap,
      ]}
    >
      {tabs.map((tab, i) => {
        const Icon = icons?.[i];
        const selected = selectedIndex === i;
        return (
          <ProfileTab
            key={tab.name}
            index={i}
            label={tab.label ?? tab.name}
            selected={selected}
            onTabPress={onTabPress}
          >
            {Icon ? <Icon active={selected} /> : undefined}
          </ProfileTab>
        );
      })}
      <Animated.View
        pointerEvents="none"
        style={[s.markerSlot, { width: `${100 / tabs.length}%` }, marker]}
      >
        <View
          style={[s.marker, variant === 'instagram' && s.instagramMarker]}
        />
      </Animated.View>
    </Animated.View>
  );
}

// The X profile's tabs, in page order: posts, replies, media, likes. Each is
// an icon, and only the selected one spells its name out beside it.
const X_TAB_ICONS = [DocumentText, MessageCircle, ClapperboardPlay, Heart];
const X_ICON = 22;
/** Between an icon and its name. */
const X_GAP = 6;
/** At each end of the row. */
const X_EDGE = 22;
/** How far the underline reaches past each side of the selected tab. */
const X_MARKER_REACH = 6;

/** Where every tab and the underline are, for wherever the pager is. */
interface XTabLayout {
  /** How much of its name each tab shows: 0 for none of it, 1 for all. */
  shown: number[];
  /** Each tab's left edge. */
  left: number[];
  markerLeft: number;
  markerWidth: number;
}

/**
 * The X tab bar. As a page comes in, its tab's name slides out from behind
 * the icon while the name of the one going slides away, the tabs between
 * shift along to keep their gaps even, and the underline stretches across.
 * All of it follows the pager, so it tracks a swipe under the finger.
 *
 * Nothing is resized to do it. The tabs and the underline are moved and
 * scaled, and a name is slid behind the edge that clips it, so a swipe costs
 * no layout pass.
 */
function XTabBar({ selectedIndex, ...props }: ProfileTabBarProps) {
  const {
    pinnedHeaderHeight,
    topInset,
    tabBarHeight,
    pagerOffset,
    activeIndex,
    tabs,
    onTabPress,
  } = props;
  const count = tabs.length;
  const [width, setWidth] = useState(0);
  // How wide each tab's name is when all of it shows.
  const [names, setNames] = useState<number[]>([]);
  const wrap = useTabBarPosition(props);
  // A tap on a tab further away than the next one slides the pager past the
  // pages between. Their names stay shut meanwhile: only the tab being left
  // and the one being gone to change. jumpFrom is the page such a slide set
  // out from, or -1 when the pager is not on one.
  const jumpFrom = useSharedValue(-1);
  const jumpTo = useSharedValue(-1);
  useAnimatedReaction(
    () => activeIndex.value,
    (target, previous) => {
      if (previous === null || previous === target) return;
      const origin = Math.round(pagerOffset.value);
      jumpFrom.value = Math.abs(target - origin) > 1 ? origin : -1;
      jumpTo.value = target;
    }
  );
  useAnimatedReaction(
    () =>
      jumpFrom.value >= 0 && Math.abs(pagerOffset.value - jumpTo.value) < 0.001,
    (arrived) => {
      if (arrived) jumpFrom.value = -1;
    }
  );
  const layout = useDerivedValue<XTabLayout>(() => {
    const offset = Math.max(0, Math.min(count - 1, pagerOffset.value));
    const from = jumpFrom.value;
    const to = jumpTo.value;
    const jumping =
      from >= 0 && to !== from && (offset - from) * (offset - to) <= 0;
    const travelled = jumping ? (offset - from) / (to - from) : 0;
    const shown: number[] = [];
    let taken = 0;
    for (let i = 0; i < count; i++) {
      const part = jumping
        ? i === from
          ? 1 - travelled
          : i === to
            ? travelled
            : 0
        : Math.max(0, 1 - Math.abs(offset - i));
      shown.push(part);
      taken += X_ICON + part * (X_GAP + (names[i] ?? 0));
    }
    // What is left over is shared out between the tabs, so the last one
    // always ends at the same place.
    const gap =
      count > 1 ? Math.max(0, (width - 2 * X_EDGE - taken) / (count - 1)) : 0;
    const left: number[] = [];
    let markerLeft = 0;
    let markerWidth = 0;
    let x = X_EDGE;
    for (let i = 0; i < count; i++) {
      const part = shown[i] ?? 0;
      const name = X_GAP + (names[i] ?? 0);
      left.push(x);
      markerLeft += part * (x - X_MARKER_REACH);
      markerWidth += part * (X_ICON + name + 2 * X_MARKER_REACH);
      x += X_ICON + part * name + gap;
    }
    return { shown, left, markerLeft, markerWidth };
  });
  const marker = useAnimatedStyle(() => ({
    transform: [
      { translateX: layout.value.markerLeft },
      { scaleX: layout.value.markerWidth },
    ],
  }));
  return (
    <Animated.View
      testID="profile-tab-bar"
      accessibilityRole="tablist"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[
        s.tabBar,
        { top: pinnedHeaderHeight + topInset, height: tabBarHeight },
        wrap,
      ]}
    >
      {tabs.map((tab, i) => (
        <XTab
          key={tab.name}
          index={i}
          label={tab.label ?? tab.name}
          selected={selectedIndex === i}
          layout={layout}
          onNameWidth={(nameWidth) =>
            setNames((current) => {
              if (current[i] === nameWidth) return current;
              const next = [...current];
              next[i] = nameWidth;
              return next;
            })
          }
          onTabPress={onTabPress}
        />
      ))}
      <Animated.View pointerEvents="none" style={[s.xMarker, marker]} />
    </Animated.View>
  );
}

function XTab({
  index,
  label,
  selected,
  layout,
  onNameWidth,
  onTabPress,
}: {
  index: number;
  label: string;
  selected: boolean;
  layout: DerivedValue<XTabLayout>;
  onNameWidth: (width: number) => void;
  onTabPress: (index: number) => void;
}) {
  const Icon = X_TAB_ICONS[index];
  const [nameWidth, setNameWidth] = useState(0);
  const place = useAnimatedStyle(() => ({
    transform: [{ translateX: layout.value.left[index] ?? 0 }],
  }));
  const icon = useAnimatedStyle(() => ({
    opacity: 0.45 + 0.55 * (layout.value.shown[index] ?? 0),
  }));
  // The name is slid to the left, behind the edge that clips it, by as much
  // of it as is not showing. Its first letters go last and come back last.
  const name = useAnimatedStyle(() => {
    const shown = layout.value.shown[index] ?? 0;
    return {
      opacity: shown,
      transform: [{ translateX: -(1 - shown) * nameWidth }],
    };
  });
  return (
    <Animated.View style={[s.xTab, place]}>
      <ProfileTab
        index={index}
        label={label}
        selected={selected}
        style={s.xTabRow}
        onTabPress={onTabPress}
      >
        <Animated.View style={icon}>
          {Icon ? (
            <Icon
              accessible={false}
              aria-hidden
              size={X_ICON}
              color={colors.ink}
            />
          ) : null}
        </Animated.View>
        <View
          style={s.xNameClip}
          onLayout={(event) => {
            const measured = event.nativeEvent.layout.width;
            setNameWidth(measured);
            onNameWidth(measured);
          }}
        >
          <Animated.Text style={[s.xName, name]} numberOfLines={1}>
            {label}
          </Animated.Text>
        </View>
      </ProfileTab>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 24,
    backgroundColor: '#eef1ee',
  },
  darkButton: { backgroundColor: colors.ink },
  buttonText: { color: colors.ink, fontWeight: '700', fontSize: 14 },
  lightText: { color: '#fff' },
  disabled: { opacity: 0.4 },
  back: { paddingHorizontal: 0, backgroundColor: 'transparent' },
  avatarBorder: {
    borderWidth: 3,
    borderColor: '#fff',
    overflow: 'hidden',
    backgroundColor: '#b4c9c6',
  },
  avatarImage: { width: '100%', height: '100%' },
  storyRing: { borderColor: '#c46269', padding: 3 },
  tabBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#d9dfdc',
  },
  profileTab: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: { color: '#6c767c', fontSize: 15, fontWeight: '600' },
  tabTextSelected: { color: '#172321', fontWeight: '800' },
  markerSlot: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: 4,
    alignItems: 'center',
  },
  marker: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#1d9bf0' },
  // Laid out at the left edge at its full size, name and all, and moved from
  // there. So its whole width takes a tap, and nothing is laid out again.
  xTab: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  xTabRow: { flex: 0, height: '100%', gap: 0, justifyContent: 'flex-start' },
  xNameClip: { marginLeft: X_GAP, overflow: 'hidden' },
  xName: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  // One point wide, and scaled to the width it should have.
  xMarker: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    width: 1,
    height: 3,
    backgroundColor: colors.ink,
    transformOrigin: 'left center',
  },
  instagramMarker: {
    backgroundColor: colors.ink,
    width: '100%',
    height: 2,
    borderRadius: 0,
    marginTop: 2,
  },
});
