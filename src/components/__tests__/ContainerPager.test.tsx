/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, createRef, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  GestureStateManager,
  useNativeGesture,
  usePanGesture,
} from 'react-native-gesture-handler';
import { cancelAnimation, scrollTo, withSpring } from 'react-native-reanimated';

import type { ContainerProps, SwipeAttempt, TabsRef } from '../../types';
import { Container } from '../Container';
import { Tab } from '../Tab';
import { useTabsContext } from '../../context';

// Where the mocked spring leaves the page it is given: at its target, unless a
// test says the settle has only got so far when the next finger lands.
let mockSpringStopsAt: number | null = null;
// What the system's reduced motion setting reads as on the next render.
let mockReduceMotion = false;

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  View: ({ children }: { children?: ReactNode }) => children,
  ActivityIndicator: () => null,
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 300, height: 800 }),
}));
jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  let tags = 0;
  // Each gesture keeps one handler tag for as long as it is mounted, so two
  // pagers, one in a page of the other, can be told apart.
  const useTaggedGesture = (config: object) => {
    const tag = React.useRef(0);
    if (tag.current === 0) tag.current = ++tags;
    return { ...config, handlerTag: tag.current };
  };
  return {
    GestureDetector: ({ children }: { children?: ReactNode }) => children,
    InterceptingGestureDetector: ({ children }: { children?: ReactNode }) =>
      children,
    usePanGesture: jest.fn(useTaggedGesture),
    useNativeGesture: jest.fn(useTaggedGesture),
    GestureStateManager: { fail: jest.fn(), activate: jest.fn() },
    useCompetingGestures: (pager: object) => pager,
  };
});
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: { View: ({ children }: { children?: ReactNode }) => children },
    Easing: { out: (easing: unknown) => easing, quad: jest.fn() },
    cancelAnimation: jest.fn(),
    scrollTo: jest.fn(),
    withSpring: jest.fn((target: number) => mockSpringStopsAt ?? target),
    withTiming: jest.fn((target: number) => target),
    makeMutable: (initial: unknown) => ({ value: initial }),
    useSharedValue: (initial: unknown) =>
      React.useRef({ value: initial }).current,
    useAnimatedRef: () => React.useRef(() => 1).current,
    useAnimatedScrollHandler: (handlers: unknown) => handlers,
    useAnimatedStyle: () => ({}),
    useAnimatedReaction: jest.fn(),
    // Worked out when it is read, not once per render, so a test can ask
    // where the pager is after each move.
    useDerivedValue: (worklet: () => unknown) => ({
      get value() {
        return worklet();
      },
    }),
    useReducedMotion: () => mockReduceMotion,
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

type PanConfig = NonNullable<Parameters<typeof usePanGesture>[0]>;
type Pager = PanConfig & { handlerTag: number };
type TouchEvent = Parameters<NonNullable<PanConfig['onTouchesDown']>>[0];
type Finger = TouchEvent['allTouches'][number];
type TouchCallback =
  | 'onTouchesDown'
  | 'onTouchesMove'
  | 'onTouchesUp'
  | 'onTouchesCancel';
type PanCallback = NonNullable<PanConfig['onActivate']>;
type PanEvent = Parameters<PanCallback>[0];
type ReleaseEvent = Parameters<NonNullable<PanConfig['onDeactivate']>>[0];
type FinalizeEvent = Parameters<NonNullable<PanConfig['onFinalize']>>[0];
type SettleSpring = {
  damping: number;
  stiffness: number;
  mass: number;
  overshootClamping?: boolean;
  velocity?: number;
  energyThreshold?: number;
};
type PagerProps = Omit<ContainerProps, 'children'>;
type Context = ReturnType<typeof useTabsContext>;

/** The page width useWindowDimensions gives above: a quarter page is 75. */
const WIDTH = 300;

let root: Root;
let host: HTMLDivElement;
let pagerRef: ReturnType<typeof createRef<TabsRef>>;
let context: Context;
type Level = 'outer' | 'inner' | 'innermost';
const nested = {} as Record<Level, Context>;

function ContextProbe({ pager }: { pager?: Level }) {
  const value = useTabsContext();
  if (pager) nested[pager] = value;
  else context = value;
  return null;
}

/** A pager of four pages, on the second unless told otherwise. */
function pagerElement(props: PagerProps) {
  return (
    <Container initialIndex={1} {...props} ref={pagerRef}>
      {['feed', 'grid', 'about', 'flash'].map((name) => (
        <Tab key={name} name={name}>
          <ContextProbe />
        </Tab>
      ))}
    </Container>
  );
}

/** Mounts a new pager. */
function mount(props: PagerProps = {}) {
  act(() => root.unmount());
  jest.clearAllMocks();
  root = createRoot(host);
  act(() => root.render(pagerElement(props)));
}

/** Renders the pager that is mounted again, as its parent would. */
function rerender(props: PagerProps = {}) {
  act(() => root.render(pagerElement(props)));
}

/** Every pager mounted, as last configured, outermost first. */
function pagers(): Pager[] {
  const byTag = new Map<number, Pager>();
  for (const { value } of jest.mocked(usePanGesture).mock.results) {
    const gesture = value as unknown as Pager;
    if (gesture.testID === 'fluid-tabs-pager') {
      byTag.set(gesture.handlerTag, gesture);
    }
  }
  return [...byTag.values()].sort((a, b) => a.handlerTag - b.handlerTag);
}

function onlyPager(): Pager {
  const [pager, ...others] = pagers();
  if (!pager || others.length > 0) throw new Error('Expected one pager');
  return pager;
}

/** A finger as Gesture Handler's touch events give it. */
function at(x: number, y = 400, id = 0): Finger {
  return { id, x, y, absoluteX: x, absoluteY: y };
}

/** A touch event for `pager`. `changed` are the fingers landing, moving or lifting. */
function touches(
  name: TouchCallback,
  all: Finger[],
  changed: Finger[] = all,
  pager: Pager = onlyPager()
) {
  act(() =>
    pager[name]!({
      handlerTag: pager.handlerTag,
      allTouches: all,
      changedTouches: changed,
      numberOfTouches: all.length,
    } as TouchEvent)
  );
}

/**
 * One finger comes down at `x` and moves sideways until the pager takes it as
 * a swipe, 16 points on, which Gesture Handler then reports to the pan. The
 * pan's own count of the travel starts again as a swipe takes hold on iOS, so
 * it is given as 0 throughout: only where the finger is on the screen can move
 * the page.
 */
function beginSwipe(x: number, sign: -1 | 1 = -1, pager: Pager = onlyPager()) {
  const tookHoldAt = x + 16 * sign;
  touches('onTouchesDown', [at(x)], undefined, pager);
  touches('onTouchesMove', [at(tookHoldAt)], undefined, pager);
  expect(GestureStateManager.activate).toHaveBeenLastCalledWith(
    pager.handlerTag
  );
  act(() =>
    pager.onActivate!({
      absoluteX: tookHoldAt,
      numberOfPointers: 1,
      translationX: 0,
    } as PanEvent)
  );
}

/** The pan reports the middle of the fingers that are down at `x`. */
function dragTo(x: number, fingers = 1, pager: Pager = onlyPager()) {
  // onUpdate may also be given as an Animated event; the pager's is a callback.
  const onUpdate = pager.onUpdate as PanCallback;
  act(() =>
    onUpdate({
      absoluteX: x,
      numberOfPointers: fingers,
      translationX: 0,
    } as PanEvent)
  );
}

function letGo(velocityX = 0, pager: Pager = onlyPager()) {
  act(() => {
    pager.onDeactivate!({
      velocityX,
      translationX: 0,
      canceled: false,
    } as ReleaseEvent);
    pager.onFinalize!({ canceled: false } as FinalizeEvent);
  });
}

/** Where the row of pages is drawn: its translateX. */
function pageX() {
  return -context.pagerPosition.value * WIDTH;
}

/** The target and spring of the settle the pager started last. */
function lastSettle() {
  const call = jest.mocked(withSpring).mock.calls.at(-1);
  if (!call) throw new Error('Expected the pager to start a settle');
  return {
    target: call[0] as number,
    spring: call[1] as unknown as SettleSpring,
  };
}

/** Forgets what has been animated and decided so far, but not the gestures. */
function forgetCalls() {
  jest.mocked(withSpring).mockClear();
  jest.mocked(cancelAnimation).mockClear();
  jest.mocked(GestureStateManager.fail).mockClear();
  jest.mocked(GestureStateManager.activate).mockClear();
}

/**
 * A swipe from x = 200, dragged `by` points and let go at `velocityX`, whose
 * settle has only brought the page as far as `x` when the test goes on.
 */
function swipeAndSettleAsFarAs(x: number, by: number, velocityX = 0) {
  mockSpringStopsAt = x;
  beginSwipe(200, by < 0 ? -1 : 1);
  dragTo(200 + by);
  letGo(velocityX);
  mockSpringStopsAt = null;
  forgetCalls();
}

beforeEach(() => {
  mockSpringStopsAt = null;
  mockReduceMotion = false;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  pagerRef = createRef<TabsRef>();
  mount();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

// These call the pager's own gesture callbacks in the order Gesture Handler
// does. Animation mocks record targets and springs, not rendered frames.
describe('a swipe on a page at rest', () => {
  it('moves the page exactly as far as the finger moves on the screen', () => {
    beginSwipe(200);
    // Nothing moves as the swipe takes hold, 16 points in.
    expect(pageX()).toBeCloseTo(-300);
    dragTo(150);
    expect(pageX()).toBeCloseTo(-334);
    dragTo(190);
    expect(pageX()).toBeCloseTo(-294);
  });

  it.each([
    { to: 122, finger: 78, page: 62, lands: 2 },
    { to: 128, finger: 72, page: 56, lands: 1 },
  ])(
    'judges a slow release by the $finger points the finger moved, not the $page the page did',
    ({ to, page, lands }) => {
      beginSwipe(200);
      dragTo(to);
      expect(pageX()).toBeCloseTo(-300 - page);
      letGo();
      expect(pagerRef.current!.getIndex()).toBe(lands);
      expect(lastSettle().target).toBe(-lands * WIDTH);
    }
  );

  it('judges a swipe dragged back the other way by where the page is drawn', () => {
    // Took hold going right, then dragged 80 left of there: the finger is 64
    // left of where it came down, short of a quarter page, the page 80 left of
    // where it was.
    beginSwipe(200, 1);
    dragTo(136);
    expect(pageX()).toBeCloseTo(-380);
    letGo();
    expect(pagerRef.current!.getIndex()).toBe(2);
  });
});

describe('the settle after a swipe', () => {
  /**
   * How far short of its target a spring at rest has the share of its starting
   * energy that Reanimated ends it at.
   */
  function endsWithin({ spring }: ReturnType<typeof lastSettle>, left: number) {
    const { stiffness, mass, velocity = 0, energyThreshold = NaN } = spring;
    const start = stiffness * left ** 2 + mass * velocity ** 2;
    return Math.sqrt((energyThreshold * start) / stiffness);
  }

  it('takes a fast flick over at the speed of the finger', () => {
    // Let go 100 points short of the next page at 1500 points a second: a
    // critically damped spring of frequency 2 x 1500 / 100.
    beginSwipe(280);
    dragTo(64);
    expect(pageX()).toBeCloseTo(-500);
    letGo(-1500);
    const settle = lastSettle();
    expect(settle.target).toBe(-600);
    expect(settle.spring).toMatchObject({
      mass: 1,
      velocity: -1500,
      overshootClamping: true,
    });
    expect(settle.spring.stiffness).toBeCloseTo(30 * 30);
    expect(settle.spring.damping).toBeCloseTo(2.002 * 30);
    expect(endsWithin(settle, 100)).toBeCloseTo(0.1);
  });

  it('moves a slow release with the spring as given', () => {
    beginSwipe(200);
    dragTo(100);
    letGo(-100);
    const settle = lastSettle();
    expect(settle.target).toBe(-600);
    expect(settle.spring).toMatchObject({
      damping: 30,
      stiffness: 200,
      mass: 1,
      velocity: -100,
    });
    // It still ends once the page is a tenth of a point from where it stops.
    expect(endsWithin(settle, 216)).toBeCloseTo(0.1);
  });

  it('is never stiffer than its bound, however fast the release reads', () => {
    beginSwipe(300);
    dragTo(24);
    expect(pageX()).toBeCloseTo(-560);
    letGo(-3000);
    expect(lastSettle().spring.stiffness).toBeCloseTo(120 * 120);
    expect(lastSettle().spring.damping).toBeCloseTo(2.002 * 120);
  });

  it('uses a spring that bounces as given', () => {
    mount({ springConfig: { damping: 10, stiffness: 200 } });
    beginSwipe(280);
    dragTo(64);
    letGo(-1500);
    expect(lastSettle().spring).toEqual({
      damping: 10,
      stiffness: 200,
      mass: 1,
      overshootClamping: true,
      velocity: -1500,
    });
  });

  it('lets a page past the first one go at the share of the speed it followed the finger at', () => {
    mount({ initialIndex: 0 });
    beginSwipe(50, 1);
    dragTo(266);
    // 200 points past the edge, followed at three tenths.
    expect(pageX()).toBeCloseTo(60);
    letGo(-500);
    expect(pagerRef.current!.getIndex()).toBe(0);
    expect(lastSettle().target).toBeCloseTo(0);
    expect(lastSettle().spring.velocity).toBeCloseTo(-150);
  });
});

describe('a finger landing on a page that is still settling', () => {
  it('stops the page where it is', () => {
    // Flicked to the third page, at -600, and 100 points short of it.
    swipeAndSettleAsFarAs(-500, -40, -1500);
    expect(pagerRef.current!.getIndex()).toBe(2);

    touches('onTouchesDown', [at(200)]);
    expect(cancelAnimation).toHaveBeenCalledWith({ value: -500 });
    expect(pageX()).toBeCloseTo(-500);
    expect(withSpring).not.toHaveBeenCalled();
  });

  it('lets the page go on to where it was going when the touch is only a tap', () => {
    swipeAndSettleAsFarAs(-500, -40, -1500);
    touches('onTouchesDown', [at(200)]);
    touches('onTouchesUp', [at(200)]);
    expect(GestureStateManager.fail).toHaveBeenCalledWith(
      onlyPager().handlerTag
    );
    expect(withSpring).toHaveBeenCalledTimes(1);
    // From a standstill, so with the spring as given.
    expect(lastSettle().target).toBe(-600);
    expect(lastSettle().spring).toMatchObject({ damping: 30, stiffness: 200 });
    expect(lastSettle().spring.velocity).toBeUndefined();
    expect(pagerRef.current!.getIndex()).toBe(2);
  });

  it('lets the page go on when the touch turns out to be a scroll', () => {
    swipeAndSettleAsFarAs(-500, -40, -1500);
    touches('onTouchesDown', [at(200)]);
    touches('onTouchesMove', [at(200, 412)]);
    expect(withSpring).toHaveBeenCalledTimes(1);
    expect(lastSettle().target).toBe(-600);
    // Once is enough: the touch ending does not start it again.
    act(() => onlyPager().onFinalize!({ canceled: false } as FinalizeEvent));
    expect(withSpring).toHaveBeenCalledTimes(1);
  });

  it('lets the page go on however else the touch ends', () => {
    swipeAndSettleAsFarAs(-500, -40, -1500);
    touches('onTouchesDown', [at(200)]);
    act(() => onlyPager().onFinalize!({ canceled: true } as FinalizeEvent));
    expect(withSpring).toHaveBeenCalledTimes(1);
    expect(lastSettle().target).toBe(-600);
  });

  describe('under a header the lists are lined up beneath', () => {
    const header = { renderHeader: () => null, estimatedHeaderHeight: 200 };
    const listOffsets = () => context.perPageScrollY.map((y) => y.value);

    /** The page showing has been scrolled 80 points since the swipe. */
    function scrollThePageShowing() {
      context.perPageScrollY[2]!.value = 80;
      context.scrollY.value = 80;
    }

    it('lines the other lists up once a page it let go on has arrived', () => {
      mount(header);
      swipeAndSettleAsFarAs(-500, -40, -1500);
      scrollThePageShowing();
      touches('onTouchesDown', [at(200)]);
      touches('onTouchesUp', [at(200)]);

      const arrived = jest.mocked(withSpring).mock.calls.at(-1)![2]!;
      // Stopped again on the way, by another finger, it has not arrived.
      act(() => arrived(false));
      expect(listOffsets()).toEqual([0, 0, 80, 0]);
      act(() => arrived(true));
      expect(listOffsets()).toEqual([80, 80, 80, 80]);
    });

    it('puts the page in place at once when motion is reduced, and lines the lists up', () => {
      mount(header);
      swipeAndSettleAsFarAs(-500, -40, -1500);
      // The setting is turned on while the page is still settling.
      mockReduceMotion = true;
      rerender(header);
      scrollThePageShowing();

      touches('onTouchesDown', [at(200)]);
      expect(pageX()).toBeCloseTo(-500);
      touches('onTouchesUp', [at(200)]);
      expect(withSpring).not.toHaveBeenCalled();
      expect(pageX()).toBeCloseTo(-600);
      expect(listOffsets()).toEqual([80, 80, 80, 80]);
    });
  });

  it.each([
    { short: 4, stops: false },
    { short: 4.5, stops: true },
  ])(
    'stops only a page more than 4 points from where it is going ($short points: $stops)',
    ({ short, stops }) => {
      swipeAndSettleAsFarAs(-600 + short, -40, -1500);
      touches('onTouchesDown', [at(200)]);
      const stopped = jest
        .mocked(cancelAnimation)
        .mock.calls.some(
          ([sharedValue]) =>
            (sharedValue as { value: unknown }).value === -600 + short
        );
      expect(stopped).toBe(stops);
      touches('onTouchesUp', [at(200)]);
      // A page left to finish needs no letting go.
      expect(withSpring).toHaveBeenCalledTimes(stops ? 1 : 0);
    }
  );

  it('carries the page on from where it was caught once the touch is a swipe', () => {
    swipeAndSettleAsFarAs(-500, -40, -1500);
    beginSwipe(200);
    expect(pageX()).toBeCloseTo(-500);
    dragTo(164);
    expect(pageX()).toBeCloseTo(-520);
    // The page is the swipe's now, not let go on behind it.
    expect(withSpring).not.toHaveBeenCalled();
    letGo();
    expect(withSpring).toHaveBeenCalledTimes(1);
  });

  it('does not send a page caught on its way to the next one back for a push onward', () => {
    // Heading to the third page, still 100 points short, pushed 20 further on.
    swipeAndSettleAsFarAs(-500, -40, -1500);
    beginSwipe(200);
    dragTo(164);
    letGo();
    expect(pagerRef.current!.getIndex()).toBe(2);
    expect(lastSettle().target).toBe(-600);
  });

  it('keeps a page caught on its way and let go without moving it on its way', () => {
    swipeAndSettleAsFarAs(-400, -40, -1500);
    beginSwipe(200);
    letGo();
    expect(pagerRef.current!.getIndex()).toBe(2);
    expect(lastSettle().target).toBe(-600);
  });

  it('sends a page caught on its way and dragged back, back', () => {
    // 200 points short of the third page, dragged 30 back: drawn 230 short.
    swipeAndSettleAsFarAs(-400, -40, -1500);
    beginSwipe(200, 1);
    dragTo(246);
    expect(pageX()).toBeCloseTo(-370);
    letGo();
    expect(pagerRef.current!.getIndex()).toBe(1);
    expect(lastSettle().target).toBe(-300);
  });

  it('goes by which way the page was moved since it was caught, not the finger since it came down', () => {
    // 100 points short of the third page. The swipe takes hold going on, 16
    // points in, and is then dragged 10 back: the finger is still 6 points on
    // from where it came down, but the page is drawn 110 short.
    swipeAndSettleAsFarAs(-500, -40, -1500);
    beginSwipe(200);
    dragTo(194);
    expect(pageX()).toBeCloseTo(-490);
    letGo();
    expect(pagerRef.current!.getIndex()).toBe(1);
  });

  it.each([
    { pushed: 180, past: 80, lands: 3 },
    { pushed: 150, past: 50, lands: 2 },
  ])(
    'lands a page pushed $past points past the page it was heading to on index $lands',
    ({ pushed, past, lands }) => {
      // 100 points short of the third page when caught.
      swipeAndSettleAsFarAs(-500, -40, -1500);
      beginSwipe(250);
      dragTo(234 - pushed);
      expect(pageX()).toBeCloseTo(-600 - past);
      letGo();
      expect(pagerRef.current!.getIndex()).toBe(lands);
    }
  );

  it('counts how far over a page springing back already was for a second swipe', () => {
    // Dragged 44 points towards the next page and let go: springing back, and
    // still 30 over when the finger lands again.
    swipeAndSettleAsFarAs(-330, -60);
    expect(pagerRef.current!.getIndex()).toBe(1);
    // Pushed 54 more: drawn 84 over. By the finger alone, 70 points since it
    // came down, it would have sprung back again.
    beginSwipe(200);
    dragTo(130);
    expect(pageX()).toBeCloseTo(-384);
    letGo();
    expect(pagerRef.current!.getIndex()).toBe(2);
  });

  it.each([
    { over: 4, lands: 2 },
    { over: 5, lands: 1 },
  ])(
    'takes a page no more than 4 points from where it is going as one at rest ($over points: lands on index $lands)',
    ({ over, lands }) => {
      swipeAndSettleAsFarAs(-300 - over, -60);
      // The finger moves 77 points, 61 of them after the swipe takes hold. At
      // rest the finger's 77 count, past a quarter page; caught, only where
      // the page is drawn does, and that is short of one.
      beginSwipe(200);
      dragTo(123);
      expect(pageX()).toBeCloseTo(-300 - over - 61);
      letGo();
      expect(pagerRef.current!.getIndex()).toBe(lands);
    }
  );
});

describe.each([
  { edge: 'first', index: 0, out: 1 as const },
  { edge: 'last', index: 3, out: -1 as const },
])(
  'a page caught springing back from past the $edge page',
  ({ index, out }) => {
    const rest = -index * WIDTH;

    beforeEach(() => {
      mount({ initialIndex: index });
      // Dragged 200 points past the edge, so drawn 60 past it, and let go. It
      // has sprung back to 45 past when the finger lands again and pushes it
      // inward.
      mockSpringStopsAt = rest + 45 * out;
      beginSwipe(150 - 100 * out, out);
      dragTo(150 + 116 * out);
      expect(pageX()).toBeCloseTo(rest + 60 * out);
      letGo();
      mockSpringStopsAt = null;
      forgetCalls();
      beginSwipe(150 + 100 * out, -out as -1 | 1);
    });

    it('does not jump as the swipe takes hold, and follows the finger as it did', () => {
      expect(pageX()).toBeCloseTo(rest + 45 * out);
      // 20 points of the finger are 6 of the page past the edge.
      dragTo(150 + 64 * out);
      expect(pageX()).toBeCloseTo(rest + 39 * out);
      // Back inside, it follows the finger point for point: 150 more of the
      // finger are the 130 it was still held out by, and 20 inside.
      dragTo(150 - 86 * out);
      expect(pageX()).toBeCloseTo(rest - 20 * out);
    });

    it('is judged by where it is drawn against that page while it is still past it', () => {
      dragTo(150 + 64 * out);
      // Pushed inward at a speed that, with no account of the page still being
      // drawn past the edge, would carry it a quarter page on.
      letGo(-700 * out);
      expect(pagerRef.current!.getIndex()).toBe(index);
      expect(lastSettle().target).toBeCloseTo(rest);
      // Let go at the share of the finger's speed the page was following at.
      expect(lastSettle().spring.velocity).toBeCloseTo(-210 * out);
    });
  }
);

describe('more than one finger', () => {
  const second = (x: number) => at(x, 400, 1);

  it('does not move the page when a second finger lands mid-swipe', () => {
    beginSwipe(100);
    dragTo(60);
    expect(pageX()).toBeCloseTo(-324);

    // The pan follows the middle of the fingers, which goes from 60 to 180.
    const fingers = [at(60), second(300)];
    touches('onTouchesDown', fingers, [fingers[1]!]);
    dragTo(180, 2);
    expect(pageX()).toBeCloseTo(-324);
    // Both fingers move 10 points, and so does the page.
    dragTo(170, 2);
    expect(pageX()).toBeCloseTo(-334);
    expect(GestureStateManager.fail).not.toHaveBeenCalled();
  });

  it('does not move the page when one of two fingers lifts', () => {
    beginSwipe(100);
    dragTo(60);
    const landed = [at(60), second(300)];
    touches('onTouchesDown', landed, [landed[1]!]);
    dragTo(170, 2);
    expect(pageX()).toBeCloseTo(-334);

    // The first finger lifts: the middle goes from 170 to the second, at 290.
    const lifting = [at(50), second(290)];
    touches('onTouchesUp', lifting, [lifting[0]!]);
    dragTo(290);
    expect(pageX()).toBeCloseTo(-334);
    dragTo(280);
    expect(pageX()).toBeCloseTo(-344);
  });

  it('leaves the jump out of a move that reports the new finger first', () => {
    beginSwipe(100);
    dragTo(60);
    dragTo(180, 2);
    expect(pageX()).toBeCloseTo(-324);
    // The touch event, when it does come, has nothing left to leave out.
    const fingers = [at(60), second(300)];
    touches('onTouchesDown', fingers, [fingers[1]!]);
    dragTo(170, 2);
    expect(pageX()).toBeCloseTo(-334);
  });

  it('still judges the release by how far the fingers moved', () => {
    // 50 points with one finger, then 30 more with two: 80 in all, past a
    // quarter page, though the page is drawn 64 over.
    beginSwipe(200);
    dragTo(150);
    const fingers = [at(150), second(350)];
    touches('onTouchesDown', fingers, [fingers[1]!]);
    dragTo(250, 2);
    dragTo(220, 2);
    expect(pageX()).toBeCloseTo(-364);
    letGo();
    expect(pagerRef.current!.getIndex()).toBe(2);
  });
});

describe('a touch on a list', () => {
  /** A finger comes down at (200, 400) and moves `dx` across and `dy` down. */
  function touchMovedBy(dx: number, dy: number, gliding: boolean) {
    context.momentumActive.value = gliding;
    touches('onTouchesDown', [at(200, 400)]);
    touches('onTouchesMove', [at(200 + dx, 400 + dy)]);
  }
  const tag = () => onlyPager().handlerTag;

  it('is left to a list that was gliding after a few points up or down', () => {
    touchMovedBy(1, 3, true);
    // The glide is noted as the finger lands, and is over.
    expect(context.momentumActive.value).toBe(false);
    expect(GestureStateManager.fail).not.toHaveBeenCalled();
    touches('onTouchesMove', [at(201, 404)]);
    expect(GestureStateManager.fail).toHaveBeenCalledWith(tag());
    expect(GestureStateManager.activate).not.toHaveBeenCalled();
  });

  it('is held from a list at rest until it has gone 10 points', () => {
    touchMovedBy(1, 4, false);
    touches('onTouchesMove', [at(201, 409)]);
    expect(GestureStateManager.fail).not.toHaveBeenCalled();
    touches('onTouchesMove', [at(201, 410)]);
    expect(GestureStateManager.fail).toHaveBeenCalledWith(tag());
  });

  it.each([
    { gliding: true, left: 'the list' },
    { gliding: false, left: 'nobody yet' },
  ])(
    'leaning sideways, 15 points across, is left to $left (gliding: $gliding)',
    ({ gliding }) => {
      // More across than down, yet not 1.4 times as much.
      touchMovedBy(15.5, 13, gliding);
      expect(jest.mocked(GestureStateManager.fail).mock.calls).toEqual(
        gliding ? [[tag()]] : []
      );
      expect(GestureStateManager.activate).not.toHaveBeenCalled();
    }
  );

  it.each([true, false])(
    'still pages when it is clearly sideways (gliding: %s)',
    (gliding) => {
      touchMovedBy(16, 2, gliding);
      expect(GestureStateManager.activate).toHaveBeenCalledWith(tag());
      expect(GestureStateManager.fail).not.toHaveBeenCalled();
    }
  );

  it('is only left to the list early for the touch that caught the glide', () => {
    touchMovedBy(0, 4, true);
    expect(GestureStateManager.fail).toHaveBeenCalledTimes(1);
    act(() => onlyPager().onFinalize!({ canceled: false } as FinalizeEvent));
    forgetCalls();

    touchMovedBy(0, 4, false);
    expect(GestureStateManager.fail).not.toHaveBeenCalled();
  });
});

describe('swipeEdgeMargin', () => {
  it.each([
    [undefined, { left: -20, top: -80 }],
    [44, { left: -44, top: -80 }],
    [0, { top: -80 }],
    [-10, { top: -80 }],
    [NaN, { left: -20, top: -80 }],
    [Infinity, { left: -20, top: -80 }],
  ])('given %s sets where a swipe can start to %j', (swipeEdgeMargin, slop) => {
    mount({ swipeEdgeMargin });
    expect(onlyPager().hitSlop).toEqual(slop);
  });
});

describe('canSwipe', () => {
  const canSwipe = jest.fn<
    boolean,
    Parameters<NonNullable<ContainerProps['canSwipe']>>
  >();

  it('is asked once a touch is seen to be a sideways swipe', () => {
    canSwipe.mockReturnValue(true);
    mount({ canSwipe });
    touches('onTouchesDown', [at(200)]);
    touches('onTouchesMove', [at(190, 402)]);
    expect(canSwipe).not.toHaveBeenCalled();
    touches('onTouchesMove', [at(184, 403)]);
    expect(canSwipe).toHaveBeenCalledTimes(1);
    expect(canSwipe).toHaveBeenCalledWith({ translationX: -16, startX: 200 });
    expect(GestureStateManager.activate).toHaveBeenCalledWith(
      onlyPager().handlerTag
    );
  });

  it('leaves a swipe it refuses to another pager', () => {
    canSwipe.mockReturnValue(false);
    mount({ canSwipe });
    touches('onTouchesDown', [at(200)]);
    touches('onTouchesMove', [at(216)]);
    expect(canSwipe).toHaveBeenCalledWith({ translationX: 16, startX: 200 });
    expect(GestureStateManager.activate).not.toHaveBeenCalled();
    expect(GestureStateManager.fail).toHaveBeenCalledWith(
      onlyPager().handlerTag
    );
    // For good: it is not asked again as the swipe goes on.
    touches('onTouchesMove', [at(260)]);
    expect(canSwipe).toHaveBeenCalledTimes(1);
    expect(GestureStateManager.activate).not.toHaveBeenCalled();
  });

  it.each([
    { gliding: true, stops: 'stops it where it is' },
    { gliding: false, stops: 'leaves it alone' },
  ])(
    'refusing a swipe that started on a list (gliding: $gliding) $stops',
    ({ gliding }) => {
      canSwipe.mockReturnValue(false);
      mount({ canSwipe });
      // The list of the page showing, 120 points down its 2000.
      context.listMounted[1]!.value = true;
      context.listScrollMetrics[1]!.value = {
        ...context.listScrollMetrics[1]!.value,
        viewportHeight: 800,
        contentHeight: 2000,
      };
      context.perPageScrollY[1]!.value = 120;
      context.momentumActive.value = gliding;

      touches('onTouchesDown', [at(200)]);
      expect(scrollTo).not.toHaveBeenCalled();
      touches('onTouchesMove', [at(216)]);
      expect(GestureStateManager.fail).toHaveBeenCalledWith(
        onlyPager().handlerTag
      );
      expect(jest.mocked(scrollTo).mock.calls).toEqual(
        gliding ? [[context.listRefs[1], 0, 120, false]] : []
      );
      expect(context.scrollY.value).toBe(gliding ? 120 : 0);
    }
  );
});

// Three pagers at most, of three pages each. `inner` sits in page `innerPage`
// of `outer`, and `innermost`, when asked for, in tab `innermostTab` of
// `inner`. Unless told otherwise, each starts on the page that holds the next
// pager in, and on its middle page if it holds none.
type Nest = {
  outer?: PagerProps;
  inner?: PagerProps;
  /** Given, a third pager is mounted in one of the inner pager's tabs. */
  innermost?: PagerProps;
  innerPage?: number;
  innermostTab?: number;
  /** False leaves the inner pager's page empty. */
  withInner?: boolean;
};

function nestElement({
  outer: outerProps,
  inner: innerProps,
  innermost: innermostProps,
  innerPage = 1,
  innermostTab = 1,
  withInner = true,
}: Nest) {
  const innermostPager = innermostProps ? (
    <Container initialIndex={1} {...innermostProps}>
      {['photos', 'videos', 'tagged'].map((name) => (
        <Tab key={name} name={name}>
          <ContextProbe pager="innermost" />
        </Tab>
      ))}
    </Container>
  ) : null;
  const innerPager = (
    <Container initialIndex={innermostProps ? innermostTab : 1} {...innerProps}>
      {['posts', 'likes', 'saved'].map((name, index) => (
        <Tab key={name} name={name}>
          <ContextProbe pager="inner" />
          {index === innermostTab ? innermostPager : null}
        </Tab>
      ))}
    </Container>
  );
  return (
    <Container initialIndex={innerPage} {...outerProps}>
      {['home', 'chats', 'profile'].map((name, index) => (
        <Tab key={name} name={name}>
          <ContextProbe pager="outer" />
          {withInner && index === innerPage ? innerPager : null}
        </Tab>
      ))}
    </Container>
  );
}

describe('a pager in a page of another pager', () => {
  let outer: Pager;
  let inner: Pager;
  let innermost: Pager;

  function mountNested(nest: Nest = {}) {
    act(() => root.unmount());
    jest.clearAllMocks();
    root = createRoot(host);
    act(() => root.render(nestElement(nest)));
    const mounted = pagers();
    const expected = nest.innermost ? 3 : nest.withInner === false ? 1 : 2;
    if (mounted.length !== expected) {
      throw new Error(`Expected ${expected} pagers`);
    }
    [outer, inner, innermost] = mounted as [Pager, Pager, Pager];
  }

  /** A finger lands on one of the inner pager's lists and moves by (dx, dy). */
  function touchOnInnerList(dx: number, dy: number, gliding = true) {
    nested.inner.momentumActive.value = gliding;
    touches('onTouchesDown', [at(200, 400)], undefined, inner);
    touches('onTouchesMove', [at(200 + dx, 400 + dy)], undefined, inner);
  }

  /**
   * One finger comes down at (x, y) on the pagers in `seen`, which hear of it
   * in that order, and moves 16 points sideways: far enough for each to judge
   * it a sideways swipe. Returns the handler tags of the pagers that took it
   * and of those that turned it down, and ends the touch for them all without
   * any of them having moved.
   */
  function sidewaysTouch(seen: Pager[], sign: -1 | 1, x = 200, y = 400) {
    forgetCalls();
    for (const pager of seen) {
      touches('onTouchesDown', [at(x, y)], undefined, pager);
    }
    for (const pager of seen) {
      touches('onTouchesMove', [at(x + 16 * sign, y)], undefined, pager);
    }
    const tags = (calls: unknown[][]) => calls.map(([tag]) => tag as number);
    const took = tags(jest.mocked(GestureStateManager.activate).mock.calls);
    const turnedDown = tags(jest.mocked(GestureStateManager.fail).mock.calls);
    for (const pager of seen) {
      act(() => pager.onFinalize!({ canceled: true } as FinalizeEvent));
    }
    return { took, turnedDown };
  }

  /**
   * `taker`, and no other pager, takes a sideways touch that the pagers in
   * `seen` all see, and every other one of them turns it down. Whichever of
   * them hears of the touch first.
   */
  function expectOnlyTaker(
    taker: Pager,
    seen: Pager[],
    sign: -1 | 1,
    x = 200,
    y = 400
  ) {
    const others = seen
      .filter((pager) => pager !== taker)
      .map((pager) => pager.handlerTag);
    for (const order of [seen, [...seen].reverse()]) {
      const { took, turnedDown } = sidewaysTouch(order, sign, x, y);
      expect(took).toEqual([taker.handlerTag]);
      expect([...new Set(turnedDown)].sort()).toEqual([...others].sort());
    }
  }

  const BACK = 1;
  const ON = -1;

  it('recognizes alongside the pager it sits in, with no canSwipe on either', () => {
    mountNested();
    expect(outer.simultaneousWith).toBeUndefined();
    expect(inner.simultaneousWith).toEqual({
      handlerTag: outer.handlerTag,
      gestureRelations: { simultaneousHandlers: [] },
    });
  });

  // Neither pager is given a canSwipe. Both see the touch.
  describe('sharing swipes with the pager it sits in', () => {
    it('takes a swipe either way from a middle tab, and the outer pager turns it down', () => {
      mountNested();
      expectOnlyTaker(inner, [outer, inner], ON);
      expectOnlyTaker(inner, [outer, inner], BACK);
    });

    it('moves alone when it takes a swipe', () => {
      mountNested();
      const before = nested.outer.pagerPosition.value;
      touches('onTouchesDown', [at(200)], undefined, outer);
      beginSwipe(200, ON, inner);
      touches('onTouchesMove', [at(184)], undefined, outer);
      expect(GestureStateManager.fail).toHaveBeenCalledWith(outer.handlerTag);
      // 50 points on from where the swipe took hold.
      dragTo(134, 1, inner);
      expect(nested.inner.pagerPosition.value).toBeCloseTo(1 + 50 / WIDTH);
      expect(nested.outer.pagerPosition.value).toBe(before);
      expect(nested.inner.pagerPanning.value).toBe(true);
      expect(nested.outer.pagerPanning.value).toBe(false);
    });

    // A swipe out of its tabs: back from the first, or on from the last.
    const ends = [
      { tab: 'first', index: 0, inward: ON, outward: BACK },
      { tab: 'last', index: 2, inward: BACK, outward: ON },
    ] as const;

    it.each(ends)(
      'on its $tab tab, leaves a swipe out of its tabs to an outer pager that has a page that way',
      ({ index, inward, outward }) => {
        mountNested({ inner: { initialIndex: index } });
        expectOnlyTaker(outer, [outer, inner], outward);
        // The other way it has a tab to go to, and keeps the swipe.
        expectOnlyTaker(inner, [outer, inner], inward);
      }
    );

    it.each(ends)(
      'on its $tab tab, keeps a swipe out of its tabs when the outer pager has no page that way either',
      ({ index, inward, outward }) => {
        // It sits in the outer pager's own first or last page.
        mountNested({ inner: { initialIndex: index }, innerPage: index });
        expectOnlyTaker(inner, [outer, inner], outward);
        expectOnlyTaker(inner, [outer, inner], inward);
      }
    );

    it('keeps a swipe out of its tabs when the outer pager does not swipe', () => {
      mountNested({
        outer: { swipeEnabled: false },
        inner: { initialIndex: 0 },
      });
      expect(outer.enabled).toBe(false);
      // A pager whose swipes are off sees no touch.
      expectOnlyTaker(inner, [inner], BACK);
      expectOnlyTaker(inner, [inner], ON);
    });

    it('leaves every swipe to an outer pager that is on its way to another page', () => {
      // From its last tab a swipe on goes to the outer pager, which is still
      // 200 points short of its last page when the finger lands again, with
      // most of the inner pager still showing.
      mountNested({ inner: { initialIndex: 2 } });
      mockSpringStopsAt = -400;
      touches('onTouchesDown', [at(200)], undefined, inner);
      touches('onTouchesMove', [at(184)], undefined, inner);
      beginSwipe(200, ON, outer);
      dragTo(100, 1, outer);
      letGo(-1500, outer);
      act(() => inner.onFinalize!({ canceled: true } as FinalizeEvent));
      mockSpringStopsAt = null;
      expect(nested.outer.activeIndex.value).toBe(2);
      expect(nested.outer.pagerPosition.value).toBeCloseTo(400 / WIDTH);

      // Back is a swipe the inner pager has a tab for. It is the outer one's.
      expectOnlyTaker(outer, [outer, inner], BACK);
      expectOnlyTaker(outer, [outer, inner], ON);
    });

    it('takes a swipe while the outer pager is still arriving at its page', () => {
      // The outer pager is flicked from its first page to the one the inner
      // pager sits in, and is 200 points short of it when a finger lands on
      // what shows of the inner pager.
      mountNested({ outer: { initialIndex: 0 } });
      mockSpringStopsAt = -100;
      beginSwipe(200, ON, outer);
      dragTo(100, 1, outer);
      letGo(-1500, outer);
      mockSpringStopsAt = null;
      expect(nested.outer.activeIndex.value).toBe(1);
      expect(nested.outer.pagerPosition.value).toBeCloseTo(100 / WIDTH);

      expectOnlyTaker(inner, [outer, inner], ON);
      expectOnlyTaker(inner, [outer, inner], BACK);
    });

    it('leaves a touch that did not land on it to the outer pager', () => {
      mountNested();
      expectOnlyTaker(outer, [outer], ON);
      expectOnlyTaker(outer, [outer], BACK);
    });

    it('leaves a touch on its own header or tab bar to the outer pager', () => {
      // 50 points down is inside the 80 the inner pager keeps for its top
      // inset and tab bar. The outer one takes swipes from its very top.
      mountNested({ outer: { swipeGestureTopInset: 0 } });
      expectOnlyTaker(outer, [outer, inner], ON, 200, 50);
      expectOnlyTaker(outer, [outer, inner], BACK, 200, 50);
      // Below them the swipe is the inner pager's again.
      expectOnlyTaker(inner, [outer, inner], ON, 200, 90);
    });

    it('no longer answers for a touch it has turned down', () => {
      // It asks for a swipe to be three times as far across as down, and gives
      // a touch 20 across and 10 down up as a scroll. To the outer pager that
      // touch is a sideways swipe, which nothing inside it is going to take.
      mountNested({ inner: { swipeDirectionRatio: 3 } });
      for (const pager of [outer, inner]) {
        touches('onTouchesDown', [at(200, 400)], undefined, pager);
      }
      touches('onTouchesMove', [at(180, 410)], undefined, inner);
      expect(GestureStateManager.fail).toHaveBeenCalledWith(inner.handlerTag);
      touches('onTouchesMove', [at(180, 410)], undefined, outer);
      expect(jest.mocked(GestureStateManager.activate).mock.calls).toEqual([
        [outer.handlerTag],
      ]);
    });

    it('answers for a swipe it is already moving, wherever the finger has gone since', () => {
      // On its first tab it takes a swipe on. The outer pager, slower to make
      // the touch out, comes to ask once the finger is 16 points back past
      // where it came down: a swipe back, which would have been its own.
      mountNested({ inner: { initialIndex: 0 } });
      touches('onTouchesDown', [at(200)], undefined, outer);
      beginSwipe(200, ON, inner);
      forgetCalls();
      touches('onTouchesMove', [at(216)], undefined, outer);
      expect(GestureStateManager.activate).not.toHaveBeenCalled();
      expect(GestureStateManager.fail).toHaveBeenCalledWith(outer.handlerTag);
    });
  });

  describe('given a canSwipe', () => {
    it('leaves what it turns down to the outer pager', () => {
      mountNested({ inner: { canSwipe: () => false } });
      expectOnlyTaker(outer, [outer, inner], ON);
      expectOnlyTaker(outer, [outer, inner], BACK);
    });

    it('can hand over just the swipes back that start at the left edge', () => {
      const awayFromTheEdge = ({ translationX, startX }: SwipeAttempt) =>
        !(translationX > 0 && startX < 32);
      mountNested({ inner: { canSwipe: awayFromTheEdge } });
      expectOnlyTaker(outer, [outer, inner], BACK, 25);
      expectOnlyTaker(inner, [outer, inner], ON, 25);
      expectOnlyTaker(inner, [outer, inner], BACK, 200);
    });

    it('is not asked about a swipe the rule already leaves to the outer pager', () => {
      const canSwipe = jest.fn(() => true);
      mountNested({ inner: { initialIndex: 0, canSwipe } });
      expectOnlyTaker(outer, [outer, inner], BACK);
      expect(canSwipe).not.toHaveBeenCalled();
    });

    it('on the outer pager, is asked only about what the inner pager leaves', () => {
      const canSwipe = jest.fn(() => false);
      mountNested({ outer: { canSwipe } });
      expectOnlyTaker(inner, [outer, inner], ON);
      expect(canSwipe).not.toHaveBeenCalled();

      // A touch the inner pager never saw is the outer one's to turn down.
      const { took, turnedDown } = sidewaysTouch([outer], ON);
      expect(took).toEqual([]);
      expect(turnedDown).toEqual([outer.handlerTag]);
      expect(canSwipe).toHaveBeenCalledWith({ translationX: -16, startX: 200 });
    });
  });

  // Bottom navigation with a profile as its last page: three tabs under a
  // header, which leave a swipe back that starts within 32 points of the left
  // edge to the pager around them.
  describe('as tabs in the last page of a main pager', () => {
    const EDGE = 32;
    const awayFromTheEdge = ({ translationX, startX }: SwipeAttempt) =>
      !(translationX > 0 && startX < EDGE);
    const both = () => [outer, inner];

    function mountTabsOn(tab: number) {
      mountNested({
        innerPage: 2,
        inner: { initialIndex: tab, canSwipe: awayFromTheEdge },
      });
    }

    it.each([0, 1, 2])(
      'takes a swipe on from tab %i wherever it starts',
      (tab) => {
        // From the last tab too, where neither pager has a page on: the tabs
        // stretch past their end, and the main pager stays put.
        mountTabsOn(tab);
        expectOnlyTaker(inner, both(), ON, 200);
        expectOnlyTaker(inner, both(), ON, 0);
      }
    );

    it.each([1, 2])('takes a swipe back from the middle of tab %i', (tab) => {
      mountTabsOn(tab);
      expectOnlyTaker(inner, both(), BACK, 200);
      expectOnlyTaker(inner, both(), BACK, EDGE);
    });

    it.each([0, 1, 2])(
      'leaves a swipe back from the left edge on tab %i to the main pager',
      (tab) => {
        mountTabsOn(tab);
        expectOnlyTaker(outer, both(), BACK, 0);
        expectOnlyTaker(outer, both(), BACK, EDGE - 1);
      }
    );

    it('leaves a swipe back from anywhere on the first tab to the main pager', () => {
      mountTabsOn(0);
      expectOnlyTaker(outer, both(), BACK, 200);
      expectOnlyTaker(outer, both(), BACK, 290);
    });

    it.each([0, 1])(
      'leaves every swipe to a main pager on, or heading to, page %i',
      (page) => {
        mountTabsOn(1);
        nested.outer.activeIndex.value = page;
        for (const sign of [ON, BACK] as const) {
          // Whether the finger is on what still shows of the tabs or not.
          expectOnlyTaker(outer, both(), sign);
          expectOnlyTaker(outer, [outer], sign);
        }
      }
    );

    it('takes a swipe on a main pager still sliding in, but not one that lands beside it', () => {
      mountTabsOn(0);
      // The finger is on the tabs: theirs, however far the page has to go.
      expectOnlyTaker(inner, both(), ON);
      // It is on what is left of the page before: the tabs never see it.
      expectOnlyTaker(outer, [outer], ON);
      expectOnlyTaker(outer, [outer], BACK);
    });
  });

  describe('once the inner pager is gone', () => {
    it('lets the outer pager take everything, even if it went while moving a swipe', () => {
      mountNested();
      touches('onTouchesDown', [at(200)], undefined, outer);
      beginSwipe(200, ON, inner);
      expect(nested.inner.pagerPanning.value).toBe(true);
      // Its page is emptied mid-swipe, and nothing more is heard from it.
      act(() => root.render(nestElement({ withInner: false })));
      act(() => outer.onFinalize!({ canceled: true } as FinalizeEvent));

      const alone = pagers().find(
        (pager) => pager.handlerTag === outer.handlerTag
      )!;
      expectOnlyTaker(alone, [alone], ON);
      expectOnlyTaker(alone, [alone], BACK);
    });

    it('goes back to leaving swipes to one that is mounted again', () => {
      mountNested();
      act(() => root.render(nestElement({ withInner: false })));
      act(() => root.render(nestElement({})));
      const mounted = pagers();
      const outerAgain = mounted.find(
        (pager) => pager.handlerTag === outer.handlerTag
      )!;
      // A new pager, with a handler tag of its own, the last given out.
      const innerAgain = mounted.at(-1)!;
      expect(innerAgain.handlerTag).toBeGreaterThan(inner.handlerTag);
      expectOnlyTaker(innerAgain, [outerAgain, innerAgain], ON);
      expectOnlyTaker(innerAgain, [outerAgain, innerAgain], BACK);
    });
  });

  describe('three deep', () => {
    const all = () => [outer, inner, innermost];

    it('recognizes alongside every pager it sits in, and its lists wait for them all', () => {
      mountNested({ innermost: {} });
      const relation = (pager: Pager) => ({
        handlerTag: pager.handlerTag,
        gestureRelations: { simultaneousHandlers: [] },
      });
      expect(innermost.simultaneousWith).toEqual([
        relation(inner),
        relation(outer),
      ]);
      expect(inner.simultaneousWith).toEqual(relation(outer));
      const waits = jest
        .mocked(useNativeGesture)
        .mock.calls.map(([config]) => config?.requireToFail);
      expect(waits).toContainEqual([
        { handlerTag: innermost.handlerTag },
        { handlerTag: inner.handlerTag },
        { handlerTag: outer.handlerTag },
      ]);
    });

    it('gives a swipe to the innermost pager that has a tab that way', () => {
      mountNested({ innermost: {} });
      expectOnlyTaker(innermost, all(), ON);
      expectOnlyTaker(innermost, all(), BACK);
    });

    it('passes a swipe back to the first pager outwards that has a page before', () => {
      // The innermost pager on its first tab, in the inner one's middle tab.
      mountNested({ innermost: { initialIndex: 0 } });
      expectOnlyTaker(inner, all(), BACK);
      expectOnlyTaker(innermost, all(), ON);

      // In the inner pager's first tab, so that has no tab before either.
      mountNested({ innermostTab: 0, innermost: { initialIndex: 0 } });
      expectOnlyTaker(outer, all(), BACK);
      expectOnlyTaker(innermost, all(), ON);
    });

    it('keeps a swipe back with the innermost pager when none of them has a page before', () => {
      mountNested({
        innerPage: 0,
        innermostTab: 0,
        innermost: { initialIndex: 0 },
      });
      expectOnlyTaker(innermost, all(), BACK);
      expectOnlyTaker(innermost, all(), ON);
    });

    it('skips a pager whose swipes are off', () => {
      // The inner pager has a tab before, but does not swipe, and sees no
      // touch. The swipe back goes on out to the outermost.
      mountNested({
        inner: { swipeEnabled: false },
        innermost: { initialIndex: 0 },
      });
      expectOnlyTaker(outer, [outer, innermost], BACK);
      expectOnlyTaker(innermost, [outer, innermost], ON);

      // With the outermost on its first page, no pager that swipes has a page
      // before, and the innermost keeps the swipe.
      mountNested({
        innerPage: 0,
        inner: { swipeEnabled: false, initialIndex: 1 },
        innermost: { initialIndex: 0 },
      });
      expectOnlyTaker(innermost, [outer, innermost], BACK);
    });

    it('leaves every swipe to an outermost pager heading to another page', () => {
      // The inner pager is still on the tab the innermost sits in, and the
      // finger is on both. Neither is where the outermost is going.
      mountNested({ innermost: {} });
      nested.outer.activeIndex.value = 2;
      expectOnlyTaker(outer, all(), ON);
      expectOnlyTaker(outer, all(), BACK);
    });

    it('leaves every swipe on the innermost pager to an inner one heading to another tab', () => {
      mountNested({ innermost: {} });
      nested.inner.activeIndex.value = 2;
      expectOnlyTaker(inner, all(), BACK);
      // On from its last tab is the outermost pager's, which has a page on.
      expectOnlyTaker(outer, all(), ON);
    });

    it('leaves a touch the innermost pager did not see to the one around it', () => {
      mountNested({ innermost: {} });
      expectOnlyTaker(inner, [outer, inner], ON);
      expectOnlyTaker(inner, [outer, inner], BACK);
    });

    it('takes no swipe while any pager around it is moving one', () => {
      mountNested({ innermost: {} });
      // The outermost pager takes a touch neither of the others saw.
      beginSwipe(200, ON, outer);
      forgetCalls();
      // A second finger lands on the innermost pager and moves sideways.
      touches('onTouchesDown', [at(100)], undefined, innermost);
      touches('onTouchesMove', [at(84)], undefined, innermost);
      expect(GestureStateManager.activate).not.toHaveBeenCalled();
      expect(GestureStateManager.fail).toHaveBeenCalledWith(
        innermost.handlerTag
      );
    });
  });

  it('has its lists wait for both pagers to turn a touch down', () => {
    mountNested();
    const waits = jest
      .mocked(useNativeGesture)
      .mock.calls.map(([config]) => config?.requireToFail);
    // The outer pager's lists wait for it alone, the inner pager's for both.
    const outerOnly = { handlerTag: outer.handlerTag };
    expect(waits).toContainEqual(outerOnly);
    expect(waits).toContainEqual([{ handlerTag: inner.handlerTag }, outerOnly]);
    expect(waits).not.toContainEqual({ handlerTag: inner.handlerTag });
  });

  it('takes no swipe of its own while the outer pager is moving one', () => {
    mountNested();
    // The outer pager takes a touch the inner one did not see.
    beginSwipe(200, -1, outer);
    expect(nested.outer.pagerPanning.value).toBe(true);
    forgetCalls();

    // A second finger lands on the inner pager, on a tab with one either
    // side, and moves sideways: a swipe it would take at any other time.
    touches('onTouchesDown', [at(100)], undefined, inner);
    touches('onTouchesMove', [at(84)], undefined, inner);
    expect(GestureStateManager.activate).not.toHaveBeenCalled();
    expect(GestureStateManager.fail).toHaveBeenCalledWith(inner.handlerTag);
  });

  it('takes a swipe the outer pager is not moving', () => {
    mountNested();
    touches('onTouchesDown', [at(200)], undefined, inner);
    touches('onTouchesMove', [at(184)], undefined, inner);
    expect(GestureStateManager.activate).toHaveBeenCalledWith(inner.handlerTag);
  });

  const onlyToTheNextPage = ({ translationX }: { translationX: number }) =>
    translationX < 0;
  const eitherWay = () => true;

  // The inner pager is on its middle tab unless `tab` says otherwise, and
  // sits in the outer pager's middle page unless `innerPage` does.
  it.each([
    {
      touch: 'clearly up or down',
      swipes: 'only to the next page',
      canSwipe: onlyToTheNextPage,
      dx: 1,
      outerLetsGo: true,
    },
    {
      touch: 'leaning',
      swipes: 'only to the next page',
      canSwipe: onlyToTheNextPage,
      dx: 3,
      outerLetsGo: false,
    },
    {
      touch: 'leaning',
      swipes: 'either way, as its canSwipe says',
      canSwipe: eitherWay,
      dx: 3,
      outerLetsGo: true,
    },
    {
      touch: 'leaning',
      swipes: 'either way, having a tab on each side',
      dx: 3,
      outerLetsGo: true,
    },
    {
      touch: 'leaning',
      swipes: 'only on, back from its first tab being for the outer pager',
      tab: 0,
      dx: 3,
      outerLetsGo: false,
    },
    {
      touch: 'clearly up or down',
      swipes: 'only on, back from its first tab being for the outer pager',
      tab: 0,
      dx: 1,
      outerLetsGo: true,
    },
    {
      touch: 'leaning',
      swipes:
        'either way from its first tab, the outer pager having no page before',
      tab: 0,
      innerPage: 0,
      dx: 3,
      outerLetsGo: true,
    },
  ])(
    'a $touch touch on its gliding list, where it swipes $swipes: the outer pager lets go too, $outerLetsGo',
    ({ canSwipe, tab = 1, innerPage = 1, dx, outerLetsGo }) => {
      mountNested({ inner: { canSwipe, initialIndex: tab }, innerPage });
      touchOnInnerList(dx, 4);
      // The inner pager leaves it to its list either way.
      const failed = jest
        .mocked(GestureStateManager.fail)
        .mock.calls.map(([handlerTag]) => handlerTag);
      expect(failed).toContain(inner.handlerTag);
      expect(failed.includes(outer.handlerTag)).toBe(outerLetsGo);
    }
  );

  it('turns a touch on its gliding list down for every pager it sits in', () => {
    mountNested({ innermost: {} });
    nested.innermost.momentumActive.value = true;
    touches('onTouchesDown', [at(200, 400)], undefined, innermost);
    touches('onTouchesMove', [at(201, 404)], undefined, innermost);
    const failed = jest
      .mocked(GestureStateManager.fail)
      .mock.calls.map(([handlerTag]) => handlerTag);
    expect(failed.sort()).toEqual(
      [outer, inner, innermost].map((pager) => pager.handlerTag).sort()
    );
  });

  it('does not turn a touch down for an outer pager that is moving a swipe', () => {
    mountNested();
    beginSwipe(200, -1, outer);
    forgetCalls();
    touchOnInnerList(0, 4);
    expect(jest.mocked(GestureStateManager.fail).mock.calls).toEqual([
      [inner.handlerTag],
    ]);
  });

  it('does not turn a touch on a list at rest down for the outer pager', () => {
    mountNested();
    touchOnInnerList(0, 4, false);
    expect(GestureStateManager.fail).not.toHaveBeenCalled();
  });
});
