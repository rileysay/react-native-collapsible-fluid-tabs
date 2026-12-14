/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useAnimatedReaction,
  type DerivedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { DefaultTabBar, type DefaultTabBarProps } from '../DefaultTabBar';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { create: (styles: unknown) => styles },
  Text: ({ children }: { children?: ReactNode }) => children,
  View: jest.fn(({ children }: { children?: ReactNode }) => children),
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children?: ReactNode }) => children,
  VirtualGestureDetector: ({ children }: { children?: ReactNode }) => children,
  ScrollView: ({ children }: { children?: ReactNode }) => children,
  useTapGesture: (config: object) => config,
}));
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: {
      View: jest.fn(({ children }: { children?: ReactNode }) => children),
      createAnimatedComponent: <T,>(component: T) => component,
    },
    Extrapolation: { CLAMP: 'clamp' },
    // Between two points, held at the ends only when asked to be.
    interpolate: (
      x: number,
      [x0, x1]: [number, number],
      [y0, y1]: [number, number],
      extrapolation?: string
    ) => {
      const t = (x - x0) / (x1 - x0);
      const held = extrapolation === 'clamp' ? Math.max(0, Math.min(t, 1)) : t;
      return y0 + (y1 - y0) * held;
    },
    scrollTo: jest.fn(),
    useAnimatedReaction: jest.fn(),
    useAnimatedRef: () => React.useRef(null),
    // A style is kept as the worklet that works it out, and a derived value
    // is worked out when it is read, so a test can ask for either as things
    // stand.
    useAnimatedStyle: (worklet: () => object) => ({ worklet }),
    useDerivedValue: (worklet: () => unknown) => ({
      get value() {
        return worklet();
      },
    }),
    useSharedValue: (initial: unknown) =>
      React.useRef({ value: initial }).current,
    useReducedMotion: () => false,
  };
});
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (value: number) => void, value: number) => fn(value),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Bar = {
  /** The header's height, and how much of it stays showing. */
  header: number;
  min: number;
  /** How far down its list the page showing is; below 0 while pulled down. */
  scroll: number;
  stretch: boolean;
  /** Where the pager is, in pages, and the width of one tab's slot. */
  pagerOffset: number;
  pillWidth: number;
  colors: DefaultTabBarProps['colors'];
  tabs: DefaultTabBarProps['tabs'];
  scrollable: boolean;
  onTabPress: DefaultTabBarProps['onTabPress'];
  /** Where the container draws the bar, and the safe-area inset under it. */
  position: DefaultTabBarProps['tabBarPosition'];
  bottomInset: number;
};

let root: Root;
let host: HTMLDivElement;

const shared = <T,>(value: T) => ({ value }) as SharedValue<T>;

/** Renders a bar of four tabs, on the second, in a window 400 points wide. */
function render(bar: Partial<Bar> = {}) {
  const {
    header = 200,
    min = 0,
    scroll = 0,
    stretch = false,
    pagerOffset = 1,
    pillWidth = 90,
    tabs = ['feed', 'grid', 'about', 'flash'].map((name) => ({ name })),
    scrollable,
    onTabPress = jest.fn(),
    colors,
    position,
    bottomInset,
  } = bar;
  jest.mocked(Animated.View).mockClear();
  jest.mocked(View).mockClear();
  jest.mocked(useAnimatedReaction).mockClear();
  act(() => {
    root.render(
      <DefaultTabBar
        tabs={tabs}
        scrollable={scrollable}
        tabCount={4}
        // An overscroll is only ever in scrollY: the list itself stays at 0.
        scrollY={shared(scroll)}
        perPageScrollY={[0, Math.max(0, scroll), 0, 0].map(shared)}
        headerHeight={shared(header)}
        activeIndex={shared(1)}
        pagerOffset={shared(pagerOffset) as DerivedValue<number>}
        pillWidth={shared(pillWidth)}
        pinnedHeaderHeight={44}
        tabBarHeight={56}
        topInset={24}
        minHeaderHeight={min}
        pullDownBehavior={stretch ? 'stretch' : 'static'}
        onTabPress={onTabPress}
        colors={colors}
        tabBarPosition={position}
        bottomInset={bottomInset}
      />
    );
  });
}

/** The style the bar last gave the animated view `matches` picks out. */
function styleOf(matches: (style: unknown[]) => boolean) {
  const style = jest
    .mocked(Animated.View)
    .mock.calls.map(([props]) => props.style as unknown)
    .findLast(
      (value): value is unknown[] => Array.isArray(value) && matches(value)
    );
  if (!style) throw new Error('Expected the animated view to be rendered');
  return style;
}

/** What an animated style works out to as things stand. */
function workedOut(style: unknown) {
  return (style as { worklet: () => object }).worklet();
}

/** How far below the pinned header and top inset the bar is drawn. */
function barY() {
  const [, placed, animated] = styleOf(
    ([, second]) =>
      typeof second === 'object' && second !== null && 'height' in second
  );
  // Its frame starts under the pinned header and the top inset.
  expect(placed).toMatchObject({ top: 68, height: 56 });
  const { transform } = workedOut(animated) as {
    transform: [{ translateY: number }];
  };
  return transform[0].translateY;
}

const pill = () => styleOf((style) => style.length === 4);

function tabButtons() {
  return jest
    .mocked(View)
    .mock.calls.map(([props]) => props)
    .filter((props) => props.accessibilityRole === 'tab');
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it.each([false, true])(
  'preserves tab content, selection and accessible presses with scrollable=%s',
  (scrollable) => {
    const onTabPress = jest.fn();
    const Icon = jest.fn((_props: { color?: string; tintColor?: string }) => (
      <span>Icon</span>
    ));
    render({
      scrollable,
      onTabPress,
      colors: { iconTint: '#345678' },
      tabs: [
        { name: 'feed', label: 'Posts', badge: 0 },
        { name: 'grid', icon: <Icon />, badge: true },
        { name: 'about', badge: false },
        { name: 'flash', badge: 'New' },
      ],
    });
    expect(host.textContent).toBe('Posts0IconaboutflashNew');
    expect(Icon.mock.calls[0]?.[0]).toMatchObject({
      color: '#345678',
      tintColor: '#345678',
    });

    // Apply the initial selection reaction as the UI runtime would on mount.
    const [read, select] = jest.mocked(useAnimatedReaction).mock.calls[0]!;
    jest.mocked(View).mockClear();
    act(() => select(read(), null));
    const buttons = tabButtons();
    expect(buttons.map((button) => button.accessibilityLabel)).toEqual([
      'Posts',
      'grid',
      'about',
      'flash',
    ]);
    expect(
      buttons.map((button) => button.accessibilityState?.selected)
    ).toEqual([false, true, false, false]);
    buttons[2]?.onAccessibilityTap?.();
    expect(onTabPress).toHaveBeenCalledWith(2);
  }
);

it('interpolates measured scrollable tabs and keeps the pill color out of the worklet', () => {
  render({
    scrollable: true,
    pagerOffset: 1.5,
    colors: { pillBackground: '#112233' },
  });
  const [, color, motion] = styleOf(
    ([base]) => typeof base === 'object' && base !== null && 'boxShadow' in base
  );
  expect(color).toEqual({ backgroundColor: '#112233' });
  expect(workedOut(motion)).toMatchObject({ opacity: 0 });

  const widths = [60, 80, 120, 100];
  let x = 3;
  tabButtons().forEach(({ onLayout }, index) => {
    const width = widths[index]!;
    onLayout?.({ nativeEvent: { layout: { x, width } } } as LayoutChangeEvent);
    x += width;
  });
  // Halfway from the second tab at x=63 to the third at x=143.
  expect(workedOut(motion)).toEqual({
    opacity: 1,
    width: 100,
    transform: [{ translateX: 103 }],
  });
});

describe('where the bar sits under the header', () => {
  it.each([
    // With no header it sits at the top, however far the list is scrolled.
    { header: 0, min: 0, scroll: 0, y: 0 },
    { header: 0, min: 0, scroll: 300, y: 0 },
    // Under a header that folds away, it rises with the list until it has.
    { header: 200, min: 0, scroll: 0, y: 200 },
    { header: 200, min: 0, scroll: 80, y: 120 },
    { header: 200, min: 0, scroll: 200, y: 0 },
    { header: 200, min: 0, scroll: 500, y: 0 },
    // Under one that keeps 60 points showing, it stops below those.
    { header: 200, min: 60, scroll: 0, y: 200 },
    { header: 200, min: 60, scroll: 80, y: 120 },
    { header: 200, min: 60, scroll: 140, y: 60 },
    { header: 200, min: 60, scroll: 500, y: 60 },
    // Under one kept whole, or asked to keep more than there is, it stays.
    { header: 200, min: 200, scroll: 500, y: 200 },
    { header: 200, min: 260, scroll: 500, y: 200 },
  ])(
    'a header of $header keeping $min, scrolled $scroll: $y',
    ({ header, min, scroll, y }) => {
      for (const stretch of [false, true]) {
        render({ header, min, scroll, stretch });
        expect(barY()).toBeCloseTo(y);
      }
    }
  );

  it.each([
    { header: 200, min: 0, stretch: true, y: 240 },
    { header: 200, min: 60, stretch: true, y: 240 },
    { header: 0, min: 0, stretch: true, y: 40 },
    { header: 200, min: 0, stretch: false, y: 200 },
    { header: 200, min: 60, stretch: false, y: 200 },
    { header: 0, min: 0, stretch: false, y: 0 },
  ])(
    'a header of $header keeping $min, pulled down 40 (stretch: $stretch): $y',
    ({ header, min, stretch, y }) => {
      render({ header, min, scroll: -40, stretch });
      expect(barY()).toBeCloseTo(y);
    }
  );

  it('follows a change of the scroll offset without another render', () => {
    const scrollY = shared(0);
    const pageY = shared(0);
    act(() => {
      root.render(
        <DefaultTabBar
          tabs={[{ name: 'feed' }, { name: 'grid' }]}
          tabCount={2}
          scrollY={scrollY}
          perPageScrollY={[pageY, shared(0)]}
          headerHeight={shared(200)}
          activeIndex={shared(0)}
          pagerOffset={shared(0) as DerivedValue<number>}
          pillWidth={shared(90)}
          pinnedHeaderHeight={44}
          tabBarHeight={56}
          topInset={24}
          minHeaderHeight={60}
          pullDownBehavior="static"
          onTabPress={jest.fn()}
        />
      );
    });
    expect(barY()).toBeCloseTo(200);
    pageY.value = 100;
    scrollY.value = 100;
    expect(barY()).toBeCloseTo(100);
    pageY.value = 900;
    scrollY.value = 900;
    expect(barY()).toBeCloseTo(60);
  });
});

describe('a bar drawn at the bottom', () => {
  /** The style of the bar's own frame: the one that gives its height. */
  const frame = () =>
    styleOf(
      ([, second]) =>
        typeof second === 'object' && second !== null && 'height' in second
    );

  it.each([0, 80, 500, -40])(
    'stays where the container puts it with the list scrolled %s',
    (scroll) => {
      render({ position: 'bottom', scroll, stretch: true });
      const [placed, sized, ...animated] = frame();
      // Not pinned under the header, and with nothing to move it.
      expect(placed).not.toHaveProperty('position');
      expect(sized).not.toHaveProperty('top');
      expect(animated).toEqual([]);
    }
  );

  it('sits above the bottom inset, which its background fills', () => {
    render({ position: 'bottom', bottomInset: 34 });
    expect(frame()[1]).toEqual({
      height: 90,
      paddingBottom: 34,
      backgroundColor: '#ffffff',
    });
  });

  it('is as tall as the room kept for it where there is no inset', () => {
    render({ position: 'bottom' });
    expect(frame()[1]).toMatchObject({ height: 56, paddingBottom: 0 });
  });

  it('still slides its pill with the pager', () => {
    render({ position: 'bottom', pillWidth: 100, pagerOffset: 1.5 });
    expect(workedOut(pill()[3])).toEqual({ transform: [{ translateX: 153 }] });
  });

  it('is drawn at the top when it is told "top", as when it is told nothing', () => {
    render({ position: 'top', header: 200, scroll: 80 });
    expect(barY()).toBeCloseTo(120);
  });
});

describe('the pill', () => {
  it('has its width in a style of its own, apart from its slide', () => {
    render({ pillWidth: 100, pagerOffset: 1.5 });
    const [, colour, width, slide] = pill();
    expect(workedOut(width)).toEqual({ width: 100 });
    // Three points of padding, and a page and a half of the way along.
    expect(workedOut(slide)).toEqual({ transform: [{ translateX: 153 }] });
    // Its colour does not animate, so it is not in either.
    expect(colour).toEqual({ backgroundColor: '#ffffff' });
  });

  it.each([
    { pagerOffset: 0, x: 3 },
    { pagerOffset: 3, x: 303 },
    // A pager's position is clamped to its pages, but an app's own may not be.
    { pagerOffset: -0.5, x: 3 },
    { pagerOffset: 3.5, x: 303 },
  ])(
    'stays on the track with the pager at $pagerOffset',
    ({ pagerOffset, x }) => {
      render({ pillWidth: 100, pagerOffset });
      expect(workedOut(pill()[3])).toEqual({ transform: [{ translateX: x }] });
    }
  );

  it('takes its colour from colors', () => {
    render({ colors: { pillBackground: '#222222' } });
    expect(pill()[1]).toEqual({ backgroundColor: '#222222' });
  });
});
