/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Animated from 'react-native-reanimated';

import type { ContainerProps } from '../../types';
import { Container } from '../Container';
import { Tab } from '../Tab';
import { useTabsContext } from '../../context';

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  View: ({ children }: { children?: ReactNode }) => children,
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
      View: jest.fn(({ children }: { children?: ReactNode }) => children),
    },
    Easing: { out: (easing: unknown) => easing, quad: jest.fn() },
    cancelAnimation: jest.fn(),
    interpolate: jest.fn(() => 0),
    scrollTo: jest.fn(),
    withSpring: jest.fn((target: number) => target),
    withTiming: jest.fn((target: number) => target),
    makeMutable: (initial: unknown) => ({ value: initial }),
    useSharedValue: (initial: unknown) =>
      React.useRef({ value: initial }).current,
    useAnimatedRef: () => React.useRef(() => 1).current,
    useAnimatedScrollHandler: (handlers: unknown) => handlers,
    useAnimatedReaction: jest.fn(),
    // A style is kept as the worklet that works it out, and a derived value
    // is worked out when it is read, so a test can ask where the chrome is
    // drawn as things stand.
    useAnimatedStyle: (worklet: () => object) => ({ worklet }),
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
jest.mock('../DefaultTabBar', () => ({ DefaultTabBar: () => null }));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Transform = { transform: Record<string, number>[] };

let root: Root;
let host: HTMLDivElement;
let context: ReturnType<typeof useTabsContext>;

function ContextProbe() {
  context = useTabsContext();
  return null;
}

/**
 * Mounts a pager of four pages 300 points wide, on the second, under a header
 * `header` points tall.
 */
function mount(header: number, props: Omit<ContainerProps, 'children'> = {}) {
  act(() => {
    root.render(
      <Container
        initialIndex={1}
        renderHeader={() => null}
        estimatedHeaderHeight={header}
        {...props}
      >
        {['feed', 'grid', 'about', 'flash'].map((name) => (
          <Tab key={name} name={name}>
            <ContextProbe />
          </Tab>
        ))}
      </Container>
    );
  });
}

/**
 * The list of the page showing is `offset` points down. Below 0 it is pulled
 * down past its top, which only scrollY carries: the list itself stays at 0.
 */
function scrollListTo(offset: number) {
  context.perPageScrollY[1]!.value = Math.max(0, offset);
  context.scrollY.value = offset;
}

/** What the animated style last given to the view `matches` picks out works out to. */
function drawn(
  matches: (props: { onLayout?: unknown; style?: unknown }) => boolean
) {
  const props = jest
    .mocked(Animated.View)
    .mock.calls.map(([value]) => value)
    .findLast(matches);
  if (!props) throw new Error('Expected the animated view to be rendered');
  const animated = (props.style as unknown[]).at(-1);
  return (animated as { worklet: () => Transform }).worklet().transform;
}

/** How far the collapsing header is drawn from where it rests. */
const headerY = () => drawn((props) => !!props.onLayout)[0]!.translateY;

/** Where the row of pages is drawn. */
function pagerRow() {
  const [across, down] = drawn(
    ({ style }) =>
      Array.isArray(style) && !!style[1] && 'width' in (style[1] as object)
  );
  return { x: across!.translateX, y: down!.translateY };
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
});

describe('where the collapsing header is drawn', () => {
  it.each([
    // Until its height is known it is held at rest.
    { header: 0, min: 0, scroll: 0, y: 0 },
    { header: 0, min: 0, scroll: 300, y: 0 },
    // One that folds away rises with the list until it has.
    { header: 200, min: 0, scroll: 0, y: 0 },
    { header: 200, min: 0, scroll: 80, y: -80 },
    { header: 200, min: 0, scroll: 200, y: -200 },
    { header: 200, min: 0, scroll: 500, y: -200 },
    // One that keeps 60 points showing stops with those left.
    { header: 200, min: 60, scroll: 80, y: -80 },
    { header: 200, min: 60, scroll: 140, y: -140 },
    { header: 200, min: 60, scroll: 500, y: -140 },
    // One kept whole, or asked to keep more than there is, does not move.
    { header: 200, min: 200, scroll: 500, y: 0 },
    { header: 200, min: 260, scroll: 500, y: 0 },
  ])(
    'a header of $header keeping $min, scrolled $scroll: $y',
    ({ header, min, scroll, y }) => {
      for (const pullDownBehavior of ['static', 'stretch'] as const) {
        mount(header, { minHeaderHeight: min, pullDownBehavior });
        scrollListTo(scroll);
        expect(headerY()).toBeCloseTo(y);
      }
    }
  );

  it.each([
    { header: 200, min: 0, pullDownBehavior: 'stretch' as const, y: 40 },
    { header: 200, min: 60, pullDownBehavior: 'stretch' as const, y: 40 },
    { header: 0, min: 0, pullDownBehavior: 'stretch' as const, y: 0 },
    { header: 200, min: 0, pullDownBehavior: 'static' as const, y: 0 },
    { header: 200, min: 60, pullDownBehavior: 'static' as const, y: 0 },
  ])(
    'a header of $header keeping $min, pulled down 40 ($pullDownBehavior): $y',
    ({ header, min, pullDownBehavior, y }) => {
      mount(header, { minHeaderHeight: min, pullDownBehavior });
      scrollListTo(-40);
      expect(headerY()).toBeCloseTo(y);
    }
  );

  it('follows the page showing, and a scroll to the top while it runs', () => {
    mount(200, { minHeaderHeight: 60 });
    scrollListTo(500);
    context.perPageScrollY[2]!.value = 30;
    context.activeIndex.value = 2;
    expect(headerY()).toBeCloseTo(-30);

    context.scrollToTopIndex.value = 2;
    context.scrollToTopOffset.value = 12;
    expect(headerY()).toBeCloseTo(-12);
  });
});

describe('where the row of pages is drawn', () => {
  it('is carried down by a pull the container drives itself, and by nothing else', () => {
    mount(200, { pullDownBehavior: 'stretch' });
    expect(pagerRow()).toEqual({ x: -300, y: 0 });
    scrollListTo(-30);
    expect(pagerRow()).toEqual({ x: -300, y: 30 });
    // Scrolling the list does not move the row.
    scrollListTo(120);
    expect(pagerRow()).toEqual({ x: -300, y: 0 });
  });

  it('stays put where the list has its own pull', () => {
    mount(200, { pullDownBehavior: 'static' });
    scrollListTo(-30);
    expect(pagerRow()).toEqual({ x: -300, y: 0 });
  });
});
