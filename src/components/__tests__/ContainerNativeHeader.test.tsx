/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAnimatedStyle } from 'react-native-reanimated';

import { Container } from '../Container';
import { NativeChrome } from '../NativeChrome';
import {
  registerNativeHeaderScroll,
  type NativeHeaderScrollHostProps,
  type NativeHeaderScrollPageProps,
} from '../SingleHeader';
import { Tab } from '../Tab';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  View: ({ children }: { children?: ReactNode }) => children,
  ScrollView: ({ children }: { children?: ReactNode }) => children,
  ActivityIndicator: () => null,
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 300, height: 800 }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children?: ReactNode }) => children,
  InterceptingGestureDetector: ({ children }: { children?: ReactNode }) =>
    children,
  usePanGesture: (config: object) => ({ ...config, handlerTag: 1 }),
  GestureStateManager: { fail: jest.fn(), activate: jest.fn() },
  useNativeGesture: () => ({ handlerTag: 2 }),
  useCompetingGestures: (pager: object) => pager,
}));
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

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Host({ children }: NativeHeaderScrollHostProps) {
  return <div data-kind="host">{children}</div>;
}

function Page({ children }: NativeHeaderScrollPageProps) {
  return <div data-kind="native-page">{children}</div>;
}

let root: Root;
let host: HTMLDivElement;

/**
 * Mounts a pager of two pages under a header and a tab bar. Each page holds
 * what a list puts inside its own scroll view for the header and tab bar.
 */
function mount() {
  act(() => {
    root.render(
      <Container
        renderHeader={() => <span data-kind="header" />}
        renderTabBar={() => <span data-kind="tab-bar" />}
      >
        {['feed', 'grid'].map((name) => (
          <Tab key={name} name={name}>
            <div data-kind="page">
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

beforeEach(() => {
  jest.clearAllMocks();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  registerNativeHeaderScroll(null);
});

it('draws the header and tab bar inside every page until native views are registered', () => {
  mount();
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
});

it('draws one header and tab bar above the pager once they are', () => {
  registerNativeHeaderScroll({ Host, Page });
  mount();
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
});
