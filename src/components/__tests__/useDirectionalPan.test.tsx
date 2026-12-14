/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GestureStateManager } from 'react-native-gesture-handler';

import {
  useDirectionalPan,
  type CanActivate,
  type YieldEarly,
} from '../useDirectionalPan';
import type { DirectionConfig } from '../../utils/gestureDirection';

jest.mock('react-native-gesture-handler', () => ({
  GestureStateManager: { activate: jest.fn(), fail: jest.fn() },
}));
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useSharedValue: (initial: unknown) =>
      React.useRef({ value: initial }).current,
  };
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Callbacks = ReturnType<typeof useDirectionalPan>;
type TouchEvent = Parameters<Callbacks['onTouchesDown']>[0];
type Point = TouchEvent['allTouches'][number];

const PAGER = 1;
const PULL = 2;
const defaults: DirectionConfig = {
  horizontalDistance: 15,
  verticalDistance: 10,
  ratio: 1.4,
};
const canPull = jest.fn<boolean, Parameters<CanActivate>>();
const canPage = jest.fn<boolean, Parameters<CanActivate>>(() => true);
const onPagerReject = jest.fn();
const yieldEarly = jest.fn<boolean, Parameters<YieldEarly>>(() => false);
let pager: Callbacks;
let pull: Callbacks;
let root: Root;
let host: HTMLDivElement;

function Probe({ config }: { config: DirectionConfig }) {
  const horizontal = useDirectionalPan(
    'horizontal',
    config,
    canPage,
    onPagerReject,
    yieldEarly
  );
  const downward = useDirectionalPan('vertical', config, canPull);
  useLayoutEffect(() => {
    pager = horizontal;
    pull = downward;
  });
  return null;
}

function point(dx: number, dy: number, id = 0): Point {
  return {
    id,
    x: 100 + dx,
    y: 300 + dy,
    absoluteX: 100 + dx,
    absoluteY: 300 + dy,
  };
}

function dispatch(
  name: keyof Callbacks,
  points: Point[],
  reverse = false,
  changed: Point[] = points
) {
  const gestures = reverse
    ? ([
        [pull, PULL],
        [pager, PAGER],
      ] as const)
    : ([
        [pager, PAGER],
        [pull, PULL],
      ] as const);
  act(() => {
    for (const [callbacks, tag] of gestures) {
      callbacks[name]({
        handlerTag: tag,
        allTouches: points,
        changedTouches: changed,
        numberOfTouches: points.length,
      } as TouchEvent);
    }
  });
}

function down(reverse = false) {
  dispatch('onTouchesDown', [point(0, 0)], reverse);
}

function move(dx: number, dy: number, reverse = false) {
  dispatch('onTouchesMove', [point(dx, dy)], reverse);
}

function expectWinner(tag: number | null) {
  expect(jest.mocked(GestureStateManager.activate).mock.calls).toEqual(
    tag === null ? [] : [[tag]]
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  canPull.mockImplementation((dy) => dy > 0);
  canPage.mockReturnValue(true);
  yieldEarly.mockReturnValue(false);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Probe config={defaults} />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

// These invoke real classifier callbacks in both delivery orders. They verify
// the direction/ownership policy, not native dispatch timing or rendered FPS.
it.each([false, true])(
  'keeps a sideways 12/7 start out of refresh (pull delivered first: %s)',
  (reverse) => {
    down(reverse);
    move(12, 7, reverse);
    expectWinner(null);
    expect(GestureStateManager.fail).not.toHaveBeenCalled();
    move(18, 9, reverse);
    expectWinner(PAGER);
    expect(GestureStateManager.fail).toHaveBeenCalledWith(PULL);
  }
);

it.each([false, true])(
  'gives a downward drag to pull and releases the list wait (pull first: %s)',
  (reverse) => {
    down(reverse);
    move(3, 11, reverse);
    expectWinner(PULL);
    expect(GestureStateManager.fail).toHaveBeenCalledWith(PAGER);
  }
);

it('yields an upward drag to native scrolling without activating either pan', () => {
  down();
  move(4, -12);
  expectWinner(null);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PAGER);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PULL);
  move(50, -12);
  expectWinner(null);
});

it('keeps horizontal ownership when a thumb curves vertically after activation', () => {
  down();
  move(-16, 4);
  move(-20, 100);
  move(10, 150);
  expectWinner(PAGER);
  expect(GestureStateManager.fail).toHaveBeenCalledTimes(1);
});

it('keeps vertical ownership when a drag later turns sideways or upward', () => {
  down();
  move(2, 12);
  move(100, 13);
  move(110, -80);
  expectWinner(PULL);
  expect(GestureStateManager.fail).toHaveBeenCalledTimes(1);
});

it('allows a short ambiguous diagonal to clarify into horizontal paging', () => {
  down();
  move(12, 12);
  move(17, 14);
  expectWinner(null);
  move(22, 14);
  expectWinner(PAGER);
});

it('bounds an exactly diagonal drag and consistently favors scrolling', () => {
  down();
  move(14, 14);
  expectWinner(null);
  // Ambiguous diagonals count as scrolling once travel reaches a third more
  // than the larger activation distance (20 points by default).
  move(20, 20);
  expectWinner(PULL);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PAGER);
});

it.each([-1, 1])(
  'recognizes a fast horizontal first move in direction %s',
  (sign) => {
    down();
    move(150 * sign, 45);
    expectWinner(PAGER);
  }
);

it('rejects paging on the old momentum-tolerance counterexample', () => {
  down();
  move(16, 30);
  expectWinner(PULL);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PAGER);
});

it('leaves a tap available to its button and resets for the next touch', () => {
  down();
  move(3, 4);
  dispatch('onTouchesUp', [point(3, 4)]);
  expectWinner(null);
  expect(GestureStateManager.fail).toHaveBeenCalledTimes(2);
  down();
  move(18, 3);
  expectWinner(PAGER);
});

it('does not turn an undecided canceled touch into a page or a refresh', () => {
  down();
  move(9, 9);
  dispatch('onTouchesCancel', [point(9, 9)]);
  move(30, 1);
  expectWinner(null);
  down();
  move(2, 12);
  expectWinner(PULL);
});

it('measures window coordinates when the view moves underneath the finger', () => {
  down();
  dispatch('onTouchesMove', [{ ...point(4, 6), x: 180, y: 90 }]);
  expectWinner(null);
  dispatch('onTouchesMove', [{ ...point(16, 6), x: 200, y: 50 }]);
  expectWinner(PAGER);
});

it('rejects an extra finger before direction selection without a centroid jump', () => {
  down();
  move(2, 3);
  const joined = [point(2, 3), point(200, 200, 1)];
  dispatch('onTouchesDown', joined, false, [joined[1]!]);
  move(80, 0);
  expectWinner(null);
  expect(GestureStateManager.fail).toHaveBeenCalledTimes(2);
});

it('turns down fingers that all land at once, whatever the last touch came to', () => {
  // What is left of a touch that was taken, or turned down, is never
  // undecided, so the next touch cannot be told by that alone.
  down();
  move(20, 2);
  expectWinner(PAGER);
  dispatch('onTouchesUp', [point(20, 2)]);
  jest.clearAllMocks();

  // Both fingers are new, so both are in changedTouches.
  dispatch('onTouchesDown', [point(0, 0), point(200, 200, 1)]);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PAGER);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PULL);
  expect(onPagerReject).toHaveBeenCalledTimes(1);
  move(40, 0);
  expectWinner(null);
});

it('does not cancel an already selected axis when another finger joins', () => {
  down();
  move(20, 2);
  // Only the new finger is in changedTouches, as Gesture Handler reports it.
  const joined = [point(20, 2), point(200, 200, 1)];
  dispatch('onTouchesDown', joined, false, [joined[1]!]);
  expectWinner(PAGER);
  expect(GestureStateManager.fail).toHaveBeenCalledTimes(1);
});

it('rechecks pull eligibility before allowing downward activation', () => {
  down();
  canPull.mockReturnValue(false);
  move(3, 12);
  expectWinner(null);
  expect(GestureStateManager.fail).toHaveBeenCalledTimes(2);
});

it('asks before activating with the travel down, then sideways, and where the touch started', () => {
  down();
  move(-18, 3);
  expect(canPage).toHaveBeenCalledTimes(1);
  expect(canPage).toHaveBeenCalledWith(3, -18, 100);
  expect(canPull).not.toHaveBeenCalled();
  expectWinner(PAGER);

  down();
  move(3, 12);
  expect(canPull).toHaveBeenCalledTimes(1);
  expect(canPull).toHaveBeenCalledWith(12, 3, 100);
  expect(canPage).toHaveBeenCalledTimes(1);
});

it('turns down a sideways swipe its recognizer refuses, for good', () => {
  canPage.mockReturnValue(false);
  down();
  move(18, 3);
  expectWinner(null);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PAGER);
  expect(onPagerReject).toHaveBeenCalledTimes(1);
  // The direction is locked, so it is not asked again as the swipe goes on.
  canPage.mockReturnValue(true);
  move(60, 3);
  expect(canPage).toHaveBeenCalledTimes(1);
  expectWinner(null);
});

it('reports every touch it turns down before it became a pan', () => {
  // A tap.
  down();
  dispatch('onTouchesUp', [point(0, 0)]);
  expect(onPagerReject).toHaveBeenCalledTimes(1);
  // A scroll.
  down();
  move(0, -12);
  expect(onPagerReject).toHaveBeenCalledTimes(2);
  // A second finger before the direction is known.
  down();
  const joined = [point(0, 0), point(200, 200, 1)];
  dispatch('onTouchesDown', joined, false, [joined[1]!]);
  expect(onPagerReject).toHaveBeenCalledTimes(3);
  // A move without the finger the touch started with.
  down();
  dispatch('onTouchesMove', [point(30, 0, 1)]);
  expect(onPagerReject).toHaveBeenCalledTimes(4);
  // A touch the system cancels.
  down();
  dispatch('onTouchesCancel', [point(0, 0)]);
  expect(onPagerReject).toHaveBeenCalledTimes(5);
  expectWinner(null);
});

it('reports nothing for a touch it takes, until that touch is cancelled', () => {
  down();
  move(20, 2);
  move(60, 2);
  dispatch('onTouchesUp', [point(60, 2)]);
  expectWinner(PAGER);
  expect(onPagerReject).not.toHaveBeenCalled();

  down();
  move(20, 2);
  dispatch('onTouchesCancel', [point(20, 2)]);
  expect(onPagerReject).toHaveBeenCalledTimes(1);
});

it('lets a recognizer give a touch up early, ahead of the shared rule', () => {
  yieldEarly.mockImplementation((_dx, dy) => Math.abs(dy) >= 4);
  down();
  move(1, 3);
  expect(yieldEarly).toHaveBeenLastCalledWith(1, 3, 100);
  expect(GestureStateManager.fail).not.toHaveBeenCalled();

  // Short of the 10 points the shared rule waits for.
  move(-2, 4);
  expect(yieldEarly).toHaveBeenLastCalledWith(-2, 4, 100);
  expect(GestureStateManager.fail).toHaveBeenCalledTimes(1);
  expect(GestureStateManager.fail).toHaveBeenCalledWith(PAGER);
  expect(onPagerReject).toHaveBeenCalledTimes(1);

  // The touch is settled for that recognizer: it is not asked again, and a
  // later sideways move is not a swipe. The other one still judges for itself.
  move(40, 4);
  expect(yieldEarly).toHaveBeenCalledTimes(2);
  expect(canPage).not.toHaveBeenCalled();
  expectWinner(null);
  expect(GestureStateManager.fail).toHaveBeenLastCalledWith(PULL);
});

it('only asks about giving a touch up while it is undecided', () => {
  down();
  move(6, 1);
  move(20, 2);
  expectWinner(PAGER);
  expect(yieldEarly).toHaveBeenCalledTimes(2);
  move(60, 30);
  expect(yieldEarly).toHaveBeenCalledTimes(2);
});

it('honors a configured ratio and keeps the decision across a React render', () => {
  act(() => root.render(<Probe config={{ ...defaults, ratio: 2 }} />));
  down();
  move(18, 10);
  expectWinner(null);
  move(22, 10);
  expectWinner(PAGER);
  act(() => root.render(<Probe config={{ ...defaults, ratio: 3 }} />));
  move(24, 20);
  expectWinner(PAGER);
});
