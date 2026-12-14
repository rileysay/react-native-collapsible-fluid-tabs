/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Platform, View } from 'react-native';
import { useTapGesture } from 'react-native-gesture-handler';
import { useAnimatedStyle } from 'react-native-reanimated';

import { useTabsContext } from '../../context';
import { Container } from '../Container';
import { NativeChrome } from '../NativeChrome';
import type { HeaderHostProps, HeaderPageProps } from '../nativeHeaderViews';
import { Tab } from '../Tab';

jest.mock('react-native', () => ({
  // iOS unless a test says otherwise. The container's own platform constants
  // are read as the file loads, on iOS, so only what reads the platform as it
  // draws, such as whether the native header is used, follows a change.
  Platform: { OS: 'ios' },
  View: jest.fn(({ children }: { children?: ReactNode }) => children),
  Text: ({ children }: { children?: ReactNode }) => children,
  ScrollView: ({ children }: { children?: ReactNode }) => children,
  ActivityIndicator: () => null,
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 300, height: 800 }),
}));
// Each detector says which gesture it was given.
const mockDetected: unknown[] = [];
jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    GestureDetector: ({
      gesture,
      children,
    }: {
      gesture: unknown;
      children?: ReactNode;
    }) => {
      mockDetected.push(gesture);
      return React.createElement('div', { 'data-kind': 'detector' }, children);
    },
    InterceptingGestureDetector: ({ children }: { children?: ReactNode }) =>
      children,
    VirtualGestureDetector: ({ children }: { children?: ReactNode }) =>
      children,
    useTapGesture: jest.fn((config: object) => config),
    usePanGesture: (config: object) => ({ ...config, handlerTag: 1 }),
    GestureStateManager: { fail: jest.fn(), activate: jest.fn() },
    // A new object for every gesture, with the config it was given.
    useNativeGesture: (config: object) => ({ ...config, handlerTag: 2 }),
    useCompetingGestures: (pager: object) => pager,
  };
});
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: {
      View: ({ children }: { children?: ReactNode }) => children,
      createAnimatedComponent: <T,>(component: T) => component,
    },
    Easing: { out: (easing: unknown) => easing, quad: jest.fn() },
    cancelAnimation: jest.fn(),
    interpolate: () => 0,
    scrollTo: jest.fn(),
    withSpring: (target: number) => target,
    withTiming: (target: number) => target,
    makeMutable: (initial: unknown) => ({ value: initial }),
    useSharedValue: (initial: unknown) =>
      React.useRef({ value: initial }).current,
    useAnimatedRef: () => React.useRef(() => 1).current,
    useAnimatedScrollHandler: (handlers: unknown) => handlers,
    useAnimatedReaction: jest.fn(),
    useAnimatedProps: (worklet: () => object) => worklet(),
    // Each style is kept as the worklet that works it out, so a test can ask
    // which were set up.
    useAnimatedStyle: jest.fn((worklet: () => object) => ({ worklet })),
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
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
// The native views, as an app built with them has. Whether it has them is
// up to each test.
let mockAvailable = true;
jest.mock('../nativeHeaderViews', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    get available() {
      return mockAvailable;
    },
    Host: ({ children }: HeaderHostProps) =>
      React.createElement('div', { 'data-kind': 'host' }, children),
    Page: ({ children }: HeaderPageProps) =>
      React.createElement('div', { 'data-kind': 'native-page' }, children),
  };
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let context: ReturnType<typeof useTabsContext>;

function ContextProbe() {
  context = useTabsContext();
  return null;
}

/**
 * Mounts a pager of two pages under a header and a tab bar. Each page holds
 * what a list puts inside its own scroll view for the header and tab bar.
 */
function mount(
  nativeHeaderScroll?: boolean,
  tabBarPosition?: 'top' | 'bottom',
  defaultBar = false
) {
  act(() => {
    root.render(
      <Container
        nativeHeaderScroll={nativeHeaderScroll}
        tabBarPosition={tabBarPosition}
        renderHeader={() => <span data-kind="header" />}
        renderTabBar={
          defaultBar ? undefined : () => <span data-kind="tab-bar" />
        }
      >
        {['feed', 'grid'].map((name) => (
          <Tab key={name} name={name}>
            <div data-kind="page">
              <ContextProbe />
              <NativeChrome />
            </div>
          </Tab>
        ))}
      </Container>
    );
  });
}

/** The kinds of the elements `selector` finds, in the order they are drawn. */
function kinds(selector: string) {
  return [...host.querySelectorAll<HTMLElement>(selector)].map(
    (element) => element.dataset.kind
  );
}

/**
 * How many of the animated styles set up are a page's own header and tab bar:
 * the only style that gives a height.
 */
function pageChromeStyles() {
  return jest
    .mocked(useAnimatedStyle)
    .mock.calls.filter(([worklet]) => 'height' in worklet()).length;
}

/** What the pull goes alongside. */
function pullAlongside() {
  return (context.pullPanGesture as { simultaneousWith: unknown[] })
    .simultaneousWith;
}

function expectHeaderInEveryPage() {
  expect(kinds('[data-kind]')).toEqual([
    'page',
    'header',
    'tab-bar',
    'page',
    'header',
    'tab-bar',
  ]);
  expect(kinds('[data-kind="page"] > *')).toEqual([
    'header',
    'tab-bar',
    'header',
    'tab-bar',
  ]);
  expect(pageChromeStyles()).toBeGreaterThanOrEqual(2);
  expect(mockDetected).toEqual([]);
  expect(pullAlongside()).toEqual(context.listNativeGestures);
}

function expectOneHeaderInHost() {
  // The host is the detector's only child, so the gesture binds to it.
  expect(kinds('[data-kind="detector"] > *')).toEqual(['host']);
  // Inside the native host, ahead of the pages, and in none of them.
  expect(kinds('[data-kind="host"] > *')).toEqual([
    'header',
    'tab-bar',
    'page',
    'page',
  ]);
  expect(kinds('[data-kind="page"] *')).toEqual([]);
  // Nothing is set up to run for a page's own on each scroll event.
  expect(pageChromeStyles()).toBe(0);
}

/** Runs `check` in development, with console.warn recorded. */
function inDevelopment(check: (warn: jest.SpyInstance) => void) {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const scope = globalThis as { __DEV__?: boolean };
  const dev = scope.__DEV__;
  try {
    scope.__DEV__ = true;
    check(warn);
  } finally {
    scope.__DEV__ = dev;
    warn.mockRestore();
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  (Platform as { OS: string }).OS = 'ios';
  mockAvailable = true;
  mockDetected.length = 0;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  (Platform as { OS: string }).OS = 'ios';
});

it('draws one header and tab bar in the native host by default', () => {
  mount();
  expectOneHeaderInHost();
});

it('draws one header and tab bar in the native host when asked', () => {
  mount(true);
  expectOneHeaderInHost();
});

it.each([
  { native: true, position: 'top', protectedBar: true },
  { native: false, position: 'top', protectedBar: false },
  { native: true, position: 'bottom', protectedBar: false },
] as const)(
  'marks the $position tab bar for the iOS tap gate only in the shared header (native=$native)',
  ({ native, position, protectedBar }) => {
    mount(native, position);
    const tagged = jest
      .mocked(View)
      .mock.calls.map(([props]) => props)
      .filter((props) => props.nativeID === 'CFTTopTabBar');
    if (!protectedBar) {
      expect(tagged).toHaveLength(0);
      return;
    }
    expect(tagged.at(-1)).toMatchObject({
      pointerEvents: 'box-none',
      children: { props: { 'data-kind': 'tab-bar' } },
    });
  }
);

it.each([
  { native: true, position: 'top' },
  { native: false, position: 'top' },
  { native: true, position: 'bottom' },
] as const)(
  'keeps $position button taps alongside momentum only in the shared header (native=$native)',
  ({ native, position }) => {
    mount(native, position, true);
    const taps = jest.mocked(useTapGesture).mock.calls;
    expect(taps.length).toBeGreaterThanOrEqual(2);
    for (const [config] of taps) {
      expect(config?.requireToFail).toBe(context.pullPanGesture);
      if (native && position === 'top') {
        expect(config?.simultaneousWith).toBe(context.hostNativeGesture);
        expect(config?.maxDistance).toBe(10);
      } else {
        expect(config?.simultaneousWith).toBeUndefined();
        expect(config?.maxDistance).toBeUndefined();
      }
    }
  }
);

it('draws them inside every page when the prop is false', () => {
  mount(false);
  expectHeaderInEveryPage();
});

// The warning is said at most once each time the library loads, so the tests
// that expect none come before the one that sets it off.

// As in Expo Go, or a build made before the library had its native views.
it('falls back to the header inside every page without a warning when the views are missing', () => {
  inDevelopment((warn) => {
    mockAvailable = false;
    mount();
    expectHeaderInEveryPage();
    mount(undefined, 'bottom');
    mount();
    expect(warn).not.toHaveBeenCalled();
  });
});

// Android draws the header once, over the pages, and a drag on it scrolls the
// list by command. The prop changes none of that.
it('leaves Android as it was, whatever the prop, without a warning', () => {
  inDevelopment((warn) => {
    (Platform as { OS: string }).OS = 'android';
    for (const available of [true, false]) {
      mockAvailable = available;
      for (const nativeHeaderScroll of [undefined, true, false]) {
        mount(nativeHeaderScroll);
        expect(kinds('[data-kind="host"]')).toEqual([]);
        expect(kinds('[data-kind]')).toEqual([
          'header',
          'tab-bar',
          'page',
          'page',
        ]);
        expect(kinds('[data-kind="page"] *')).toEqual([]);
        expect(pullAlongside()).toEqual(context.listNativeGestures);
      }
    }
    expect(warn).not.toHaveBeenCalled();
  });
});

// In development it says once why the prop changed nothing.
it('falls back and warns once when the prop is true and the views are missing', () => {
  inDevelopment((warn) => {
    mockAvailable = false;
    mount(true);
    expectHeaderInEveryPage();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('nativeHeaderScroll');
    mount(false);
    mount(true);
    mount();
    mount(true, 'bottom');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

// The host holds the active list's pan, so a drag on a bar inside it would
// scroll the list.
it('keeps a bottom tab bar out of the native host', () => {
  mount(undefined, 'bottom');
  expect(kinds('[data-kind="host"] > *')).toEqual(['header', 'page', 'page']);
  expect(kinds('[data-kind="host"] [data-kind="tab-bar"]')).toEqual([]);
  // Drawn after the host, over the pages, as it is without one.
  expect(kinds('[data-kind="detector"] + [data-kind="tab-bar"]')).toEqual([
    'tab-bar',
  ]);

  mount(false, 'bottom');
  expect(kinds('[data-kind]')).toEqual([
    'page',
    'header',
    'page',
    'header',
    'tab-bar',
  ]);
});

it('gives the host a Native gesture set up as the lists are', () => {
  mount();
  const { hostNativeGesture, listNativeGestures } = context;
  expect(mockDetected.at(-1)).toBe(hostNativeGesture);
  expect(listNativeGestures).toHaveLength(2);
  expect(listNativeGestures).not.toContain(hostNativeGesture);
  // The same wait for the pager, and the same stop to a header scroll.
  const list = listNativeGestures[0] as Record<string, unknown>;
  expect(hostNativeGesture.requireToFail).toBe(list.requireToFail);
  expect(hostNativeGesture.requireToFail).toEqual({ handlerTag: 1 });
  expect(hostNativeGesture.onTouchesDown).toBe(list.onTouchesDown);
});

// A list's pan, once in the host, is looked up by the host's gesture.
it('lets the pull go alongside the host gesture as well as the lists', () => {
  mount();
  expect(pullAlongside()).toEqual([
    ...context.listNativeGestures,
    context.hostNativeGesture,
  ]);
});

it('moves the header into and out of the host as the prop changes', () => {
  mount(false);
  expect(kinds('[data-kind="host"]')).toEqual([]);
  mount();
  expect(kinds('[data-kind="host"] > *')).toEqual([
    'header',
    'tab-bar',
    'page',
    'page',
  ]);
  mount(false);
  expect(kinds('[data-kind="host"]')).toEqual([]);
  expect(kinds('[data-kind="page"] > *')).toEqual([
    'header',
    'tab-bar',
    'header',
    'tab-bar',
  ]);
  mount(true);
  expect(kinds('[data-kind="host"] > *')).toEqual([
    'header',
    'tab-bar',
    'page',
    'page',
  ]);
});
