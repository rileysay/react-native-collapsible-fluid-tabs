/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Platform } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';

import type { ContainerProps, TabBarRenderProps } from '../../types';
import { Container } from '../Container';
import { FlatList } from '../FlatList';
import { ScrollView } from '../ScrollView';
import { Tab } from '../Tab';
import { useTabsContext } from '../../context';
import { useCollapsibleHeader } from '../../hooks';

// The device's bottom safe-area inset on the next render.
let mockBottomInset = 34;
// What the default tab bar was last rendered with.
let mockDefaultBar: TabBarRenderProps | null = null;

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const flatten = (style: unknown): Record<string, unknown> =>
    Array.isArray(style)
      ? Object.assign({}, ...style.map(flatten))
      : style && typeof style === 'object'
        ? (style as Record<string, unknown>)
        : {};
  // A view is drawn as an element that says which edge its style pins it to
  // and how far from it, how tall it makes it, whether it is hidden and how
  // it takes touches. Its onLayout is kept on the element, for a test to
  // report a layout to.
  const View = ({
    children,
    style,
    pointerEvents,
    onLayout,
  }: {
    children?: ReactNode;
    style?: unknown;
    pointerEvents?: string;
    onLayout?: unknown;
  }) => {
    const flat = flatten(style);
    const pinned =
      flat.position !== 'absolute'
        ? undefined
        : typeof flat.bottom === 'number' && flat.top === undefined
          ? 'bottom'
          : flat.top === 0 && flat.bottom === undefined
            ? 'top'
            : undefined;
    return React.createElement(
      'div',
      {
        'data-pinned': pinned,
        'data-elevation': flat.elevation,
        'data-z-index': flat.zIndex,
        'data-inset': pinned === 'bottom' ? flat.bottom : undefined,
        'data-height':
          typeof flat.height === 'number' ? flat.height : undefined,
        'data-hidden': flat.opacity === 0 ? '' : undefined,
        'data-touches': pointerEvents,
        'ref': (element: HTMLElement | null) => {
          if (element) Object.assign(element, { onLayout });
        },
      },
      children
    );
  };
  return {
    // Set by each test. The container's own platform constants are read as
    // the file loads, on iOS, so neither the web's nor Android's paths run.
    Platform: { OS: 'ios' },
    View,
    ScrollView: View,
    ActivityIndicator: () => null,
    StyleSheet: { create: (styles: unknown) => styles },
    useWindowDimensions: () => ({ width: 300, height: 800 }),
  };
});
jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  let tags = 0;
  const useTaggedGesture = (config: object) => {
    const tag = React.useRef(0);
    if (tag.current === 0) tag.current = ++tags;
    return { ...config, handlerTag: tag.current };
  };
  return {
    GestureDetector: ({ children }: { children?: ReactNode }) => children,
    InterceptingGestureDetector: ({ children }: { children?: ReactNode }) =>
      children,
    RefreshControl: () => null,
    usePanGesture: jest.fn(useTaggedGesture),
    useNativeGesture: useTaggedGesture,
    GestureStateManager: { fail: jest.fn(), activate: jest.fn() },
    useCompetingGestures: (pager: object) => pager,
  };
});
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireMock<{
    View: (props: { children?: ReactNode }) => ReactNode;
  }>('react-native');
  // A list is drawn as an element holding what it would scroll.
  const list = (...children: ReactNode[]) =>
    React.createElement('div', { 'data-kind': 'list' }, ...children);
  const shared = (initial: unknown) => {
    const value = {
      value: initial,
      modify: (change: (current: unknown) => unknown) => {
        value.value = change(value.value);
      },
    };
    return value;
  };
  return {
    __esModule: true,
    default: {
      View,
      ScrollView: ({ children }: { children?: ReactNode }) => list(children),
      FlatList: ({
        ListHeaderComponent,
        ListFooterComponent,
      }: {
        ListHeaderComponent?: ReactNode;
        ListFooterComponent?: ReactNode;
      }) => list(ListHeaderComponent, ListFooterComponent),
      createAnimatedComponent: <T,>(component: T) => component,
    },
    Easing: { out: (easing: unknown) => easing, quad: jest.fn() },
    cancelAnimation: jest.fn(),
    interpolate: () => 0,
    scrollTo: jest.fn(),
    withSpring: (target: number) => target,
    withTiming: (target: number) => target,
    makeMutable: (initial: unknown) => shared(initial),
    useSharedValue: (initial: unknown) => {
      const ref = React.useRef<ReturnType<typeof shared>>(null);
      ref.current ??= shared(initial);
      return ref.current;
    },
    useAnimatedRef: () => React.useRef(() => 1).current,
    useAnimatedScrollHandler: (handlers: unknown) => handlers,
    useAnimatedReaction: jest.fn(),
    useAnimatedProps: (worklet: () => object) => worklet(),
    // A style is worked out as it is set up, which is all a layout needs.
    useAnimatedStyle: (worklet: () => object) => worklet(),
    useDerivedValue: (worklet: () => unknown) => ({
      get value() {
        return worklet();
      },
    }),
    useReducedMotion: () => false,
  };
});
jest.mock('react-native-worklets', () => ({
  runOnUISync: (worklet: () => unknown) => worklet(),
  scheduleOnRN: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({
    top: 24,
    bottom: mockBottomInset,
    left: 0,
    right: 0,
  }),
}));
jest.mock('../DefaultTabBar', () => ({
  DefaultTabBar: (props: TabBarRenderProps) => {
    mockDefaultBar = props;
    return <span data-kind="default-bar" />;
  },
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type PagerProps = Omit<ContainerProps, 'children'>;
type Level = 'outer' | 'inner';
type Pan = { handlerTag: number; hitSlop?: object; testID?: string };

let root: Root;
let host: HTMLDivElement;
const contexts = {} as Record<Level, ReturnType<typeof useTabsContext>>;
const headers = {} as Record<Level, ReturnType<typeof useCollapsibleHeader>>;
const bars = {} as Record<Level, TabBarRenderProps>;

function Probe({ pager }: { pager: Level }) {
  contexts[pager] = useTabsContext();
  headers[pager] = useCollapsibleHeader();
  return null;
}

/** A tab bar that draws a mark and keeps what it was given. */
const tabBarOf = (pager: Level) => (props: TabBarRenderProps) => {
  bars[pager] = props;
  return <span data-kind="tab-bar" data-pager={pager} />;
};

/**
 * A pager of two pages, the first a scroll view and the second a flat list,
 * or, given `within`, whatever that is.
 */
function pagerElement(pager: Level, props: PagerProps, within?: ReactNode) {
  return (
    <Container renderTabBar={tabBarOf(pager)} {...props}>
      <Tab name="feed">
        <div data-kind="page" data-pager={pager}>
          <Probe pager={pager} />
          <ScrollView />
        </div>
      </Tab>
      <Tab name="grid">
        <div data-kind="page" data-pager={pager}>
          {within ?? <FlatList data={[]} renderItem={() => null} />}
        </div>
      </Tab>
    </Container>
  );
}

function mount(props: PagerProps = {}) {
  act(() => root.render(pagerElement('outer', props)));
}

/** A pager in the second page of another. */
function mountNested(outerProps: PagerProps, innerProps: PagerProps = {}) {
  act(() =>
    root.render(
      pagerElement('outer', outerProps, pagerElement('inner', innerProps))
    )
  );
}

function all(selector: string) {
  return [...host.querySelectorAll<HTMLElement>(selector)];
}

/** Whether `later` is drawn after `earlier`, and so on top of it where they overlap. */
function drawnAfter(later: Element, earlier: Element) {
  const order = all('*');
  return (
    order.indexOf(later as HTMLElement) > order.indexOf(earlier as HTMLElement)
  );
}

/** The heights of the spacers above and below what each of a pager's lists scrolls. */
function listSpacers(pager: Level = 'outer') {
  return all(`[data-kind="page"][data-pager="${pager}"] > [data-kind="list"]`)
    .map((list) =>
      [...list.children]
        .filter((child) => child.hasAttribute('data-height'))
        .map((child) => Number(child.getAttribute('data-height')))
    )
    .map((heights) => ({ top: heights[0], bottom: heights.at(-1) }));
}

/** Where a swipe may start on each pager mounted, outermost first. */
function hitSlops() {
  const byTag = new Map<number, Pan>();
  for (const { value } of jest.mocked(usePanGesture).mock.results) {
    const pan = value as unknown as Pan;
    if (pan.testID === 'fluid-tabs-pager') byTag.set(pan.handlerTag, pan);
  }
  return [...byTag.values()]
    .sort((a, b) => a.handlerTag - b.handlerTag)
    .map((pan) => pan.hitSlop);
}

/** Reports a layout to the view drawn as `element`, as the native side does. */
function layout(element: Element, width: number, height: number) {
  const { onLayout } = element as Element & {
    onLayout?: (event: object) => void;
  };
  if (!onLayout) throw new Error('Expected the view to listen for its layout');
  act(() => onLayout({ nativeEvent: { layout: { width, height } } }));
}

const setPlatform = (os: 'ios' | 'android') => {
  (Platform as { OS: string }).OS = os;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockBottomInset = 34;
  mockDefaultBar = null;
  // Android draws the header and tab bar once, over the pages. iOS draws
  // them inside each page's own scroll view, which has tests of its own.
  setPlatform('android');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('a tab bar at the top, as it is unless asked for at the bottom', () => {
  it('keeps the pinned header above elevated Android content', () => {
    mount({ renderPinnedHeader: () => <span data-kind="pinned-header" /> });
    const slot = all('[data-kind="pinned-header"]')[0]!.parentElement!;
    expect(slot.dataset.elevation).toBe('1000');
    expect(slot.dataset.zIndex).toBe('1000');
  });

  it('is drawn in the chrome above the pages', () => {
    mount();
    const drawn = all('[data-kind="tab-bar"]');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.parentElement!.dataset.pinned).toBe('top');
    expect(all('[data-pinned="bottom"]')).toEqual([]);
    // Ahead of the pages, over which its own layer order lifts it.
    expect(drawnAfter(all('[data-kind="page"]')[0]!, drawn[0]!)).toBe(true);
  });

  it('has its height kept above every list, and only the safe area below', () => {
    mount();
    // The top inset and the bar; the bottom inset and the gap under a list.
    expect(listSpacers()).toEqual([
      { top: 80, bottom: 50 },
      { top: 80, bottom: 50 },
    ]);
    expect(contexts.outer.tabBarHeight).toBe(56);
    expect(contexts.outer.bottomInset).toBe(34);
    expect(contexts.outer.bottomBarsHeight).toBe(0);
    expect(headers.outer.tabBarHeight).toBe(56);
    expect(headers.outer.contentTop).toBe(80);
  });

  it('keeps swipes from starting on it, and nowhere at the bottom', () => {
    mount();
    expect(hitSlops()).toEqual([{ left: -20, top: -80 }]);
  });

  it('is told where it is and what the bottom inset is', () => {
    mount();
    expect(bars.outer).toMatchObject({
      tabBarPosition: 'top',
      tabBarHeight: 56,
      bottomInset: 34,
    });
  });
});

describe('a tab bar at the bottom', () => {
  it('is drawn once, in a slot pinned to the bottom edge over the pages', () => {
    mount({ tabBarPosition: 'bottom' });
    const drawn = all('[data-kind="tab-bar"]');
    expect(drawn).toHaveLength(1);
    const slot = drawn[0]!.parentElement!;
    expect(slot.dataset.pinned).toBe('bottom');
    expect(slot.dataset.inset).toBe('0');
    // Touches beside a bar narrower than the slot reach the page beneath.
    expect(slot.dataset.touches).toBe('box-none');
    // It is in no page, and after them all, so on top of them.
    expect(drawn[0]!.closest('[data-kind="page"]')).toBeNull();
    for (const page of all('[data-kind="page"]')) {
      expect(drawnAfter(slot, page)).toBe(true);
    }
    // Nothing of it is left in the chrome at the top.
    expect(all('[data-pinned="top"] [data-kind="tab-bar"]')).toEqual([]);
  });

  it('is given the same props, with where it is and the bottom inset', () => {
    mount({ tabBarPosition: 'bottom', tabBarHeight: 64 });
    expect(bars.outer).toMatchObject({
      tabBarPosition: 'bottom',
      tabBarHeight: 64,
      bottomInset: 34,
      topInset: 24,
      tabCount: 2,
    });
    expect(bars.outer.pagerOffset.value).toBe(0);
    expect(bars.outer.tabs.map((tab) => tab.name)).toEqual(['feed', 'grid']);
    act(() => bars.outer.onTabPress(1));
    expect(bars.outer.activeIndex.value).toBe(1);
  });

  it('has nothing kept for it at the top', () => {
    mount({ tabBarPosition: 'bottom' });
    // Only the top inset is left above a list.
    expect(listSpacers().map((spacers) => spacers.top)).toEqual([24, 24]);
    expect(contexts.outer.tabBarHeight).toBe(0);
    expect(headers.outer.tabBarHeight).toBe(0);
    expect(headers.outer.contentTop).toBe(24);
  });

  it('has its height left below every list, on top of the bottom inset', () => {
    mount({ tabBarPosition: 'bottom' });
    expect(contexts.outer.bottomInset).toBe(34 + 56);
    expect(contexts.outer.bottomBarsHeight).toBe(56);
    // And the gap every list leaves under its content.
    expect(listSpacers().map((spacers) => spacers.bottom)).toEqual([106, 106]);

    mockBottomInset = 0;
    mount({ tabBarPosition: 'bottom', tabBarHeight: 70 });
    expect(contexts.outer.bottomInset).toBe(70);
    expect(listSpacers().map((spacers) => spacers.bottom)).toEqual([86, 86]);
  });

  it.each([-20, NaN, Infinity])(
    'leaves no room below a list for a height of %s',
    (tabBarHeight) => {
      mount({ tabBarPosition: 'bottom', tabBarHeight });
      expect(contexts.outer.bottomInset).toBe(34);
      expect(listSpacers().map((spacers) => spacers.bottom)).toEqual([50, 50]);
    }
  );

  it('keeps swipes from starting in the strip left for it, and under no bar at the top', () => {
    mount({ tabBarPosition: 'bottom' });
    expect(hitSlops()).toEqual([{ left: -20, top: -24, bottom: -90 }]);

    // With no room left for a bar, there is no strip.
    mount({ tabBarPosition: 'bottom', tabBarHeight: 0 });
    expect(hitSlops()).toEqual([{ left: -20, top: -24 }]);
  });

  it.each(['top', 'bottom'] as const)(
    'at the %s, is shown once its first list has left the right room at the top',
    (tabBarPosition) => {
      mount({ tabBarPosition });
      const container = host.firstElementChild!;
      expect(container.hasAttribute('data-hidden')).toBe(true);
      layout(container, 300, 800);
      const spacer = all('[data-kind="list"] > [data-height]')[0]!;
      const height = tabBarPosition === 'top' ? 80 : 24;
      expect(Number(spacer.dataset.height)).toBe(height);
      layout(spacer, 300, height);
      expect(container.hasAttribute('data-hidden')).toBe(false);
    }
  );

  it('is the default bar when no other is given, told that it is at the bottom', () => {
    mount({ tabBarPosition: 'bottom', renderTabBar: undefined });
    const drawn = all('[data-kind="default-bar"]');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.parentElement!.dataset.pinned).toBe('bottom');
    expect(mockDefaultBar).toMatchObject({
      tabBarPosition: 'bottom',
      tabBarHeight: 56,
      bottomInset: 34,
    });
  });

  it('is at the top for anything but "bottom"', () => {
    mount({ tabBarPosition: 'left' as unknown as 'top' });
    expect(bars.outer.tabBarPosition).toBe('top');
    expect(contexts.outer.tabBarHeight).toBe(56);
  });
});

describe('a container in a page of one with its bar at the bottom', () => {
  it('leaves room for that bar under its own lists', () => {
    mountNested({ tabBarPosition: 'bottom', tabBarHeight: 60 });
    expect(contexts.inner.bottomBarsHeight).toBe(60);
    expect(contexts.inner.bottomInset).toBe(34 + 60);
    // Its own bar is at the top, and is kept room for there as ever.
    expect(listSpacers('inner')).toEqual([
      { top: 80, bottom: 110 },
      { top: 80, bottom: 110 },
    ]);
    expect(contexts.inner.tabBarHeight).toBe(56);
    // The outer pager's own list clears the same bar.
    expect(listSpacers('outer')).toEqual([{ top: 24, bottom: 110 }]);
  });

  it('adds a bar of its own at the bottom to it', () => {
    mountNested(
      { tabBarPosition: 'bottom', tabBarHeight: 60 },
      { tabBarPosition: 'bottom', tabBarHeight: 40 }
    );
    expect(contexts.inner.bottomBarsHeight).toBe(100);
    expect(contexts.inner.bottomInset).toBe(34 + 100);
    expect(listSpacers('inner')).toEqual([
      { top: 24, bottom: 150 },
      { top: 24, bottom: 150 },
    ]);
    // The outer pager's list is under its own bar alone.
    expect(listSpacers('outer')).toEqual([{ top: 24, bottom: 110 }]);
  });

  it('draws a bar of its own at the bottom above that bar', () => {
    mountNested(
      { tabBarPosition: 'bottom', tabBarHeight: 60 },
      { tabBarPosition: 'bottom', tabBarHeight: 40 }
    );
    const slotOf = (pager: Level) =>
      all(`[data-kind="tab-bar"][data-pager="${pager}"]`)[0]!.parentElement!;
    expect(slotOf('outer').dataset).toMatchObject({
      pinned: 'bottom',
      inset: '0',
    });
    expect(slotOf('inner').dataset).toMatchObject({
      pinned: 'bottom',
      inset: '60',
    });
    // It is told the same bottom inset, and its own height.
    expect(bars.inner).toMatchObject({
      tabBarPosition: 'bottom',
      tabBarHeight: 40,
      bottomInset: 34,
    });
    // No swipe of its own starts anywhere under the top of its bar.
    expect(hitSlops()).toEqual([
      { left: -20, top: -24, bottom: -94 },
      { left: -20, top: -24, bottom: -134 },
    ]);
  });

  it('with its own bar at the top, takes swipes from over the outer bar as from anywhere', () => {
    mountNested({ tabBarPosition: 'bottom', tabBarHeight: 60 });
    expect(hitSlops()).toEqual([
      { left: -20, top: -24, bottom: -94 },
      { left: -20, top: -80 },
    ]);
  });

  it('has nothing more to clear under a bar at the top', () => {
    mountNested({});
    expect(contexts.inner.bottomBarsHeight).toBe(0);
    expect(contexts.inner.bottomInset).toBe(34);
    expect(listSpacers('inner')).toEqual([
      { top: 80, bottom: 50 },
      { top: 80, bottom: 50 },
    ]);
  });
});

describe('on iOS, where each page draws the header inside its own scroll view', () => {
  const header = () => <span data-kind="header" />;
  /** What the first page's scroll view holds of the header and tab bar. */
  const inFirstList = () =>
    all('[data-kind="list"]')[0]!.querySelectorAll('[data-kind]').length;

  beforeEach(() => setPlatform('ios'));

  it('draws a bar at the top in there with the header', () => {
    mount({ renderHeader: header });
    expect(all('[data-kind="list"] [data-kind="header"]')).toHaveLength(1);
    expect(all('[data-kind="list"] [data-kind="tab-bar"]')).toHaveLength(1);
    expect(all('[data-kind="tab-bar"]')).toHaveLength(1);
    expect(inFirstList()).toBe(2);
    // The frame the page's chrome is given covers the top inset and the bar.
    expect(
      all('[data-kind="list"] > [data-pinned="top"]')[0]!.dataset.height
    ).toBe('80');
  });

  it('draws a bar at the bottom once, outside them, and leaves the header in there', () => {
    mount({ renderHeader: header, tabBarPosition: 'bottom' });
    expect(all('[data-kind="list"] [data-kind="header"]')).toHaveLength(1);
    expect(all('[data-kind="list"] [data-kind="tab-bar"]')).toEqual([]);
    expect(inFirstList()).toBe(1);
    const drawn = all('[data-kind="tab-bar"]');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.parentElement!.dataset.pinned).toBe('bottom');
    // The page's chrome is no taller than the top inset.
    expect(
      all('[data-kind="list"] > [data-pinned="top"]')[0]!.dataset.height
    ).toBe('24');
  });
});
