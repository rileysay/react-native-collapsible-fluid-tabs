import { useCallback, useMemo } from 'react';
import {
  GestureStateManager,
  type usePanGesture,
} from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';

import {
  resolvePanDirection,
  type DirectionConfig,
} from '../utils/gestureDirection';

type PanConfig = NonNullable<Parameters<typeof usePanGesture>[0]>;
type DirectionCallbacks = Required<
  Pick<
    PanConfig,
    'onTouchesDown' | 'onTouchesMove' | 'onTouchesUp' | 'onTouchesCancel'
  >
>;
type TouchStart = {
  id: number;
  x: number;
  y: number;
};

/**
 * Asked once a touch is seen to go this recognizer's way, with how far it has
 * gone down and sideways and where on the screen it started. Returning false
 * turns the touch down instead of taking it. Note the order: down comes first
 * here, sideways first in `YieldEarly`.
 */
export type CanActivate = (
  translationY: number,
  translationX: number,
  startX: number
) => boolean;

/**
 * Asked on every move of a touch not yet decided, with how far it has gone
 * sideways and down and where on the screen it started. Returning true turns
 * the touch down there and then, ahead of the rule both recognizers share. It
 * can only make this recognizer give up sooner, never take a touch sooner, so
 * the two still cannot both take one.
 */
export type YieldEarly = (
  translationX: number,
  translationY: number,
  startX: number
) => boolean;

/**
 * Both recognizers use this classifier with identical thresholds. Each keeps
 * its own touch lifetime because their hit regions and enabled states differ.
 * They can only activate for opposite outcomes, regardless of callback order.
 *
 * `canActivate`, `onReject` and `yieldEarly` run with the touch callbacks, so
 * on the UI thread on native. `onReject` is called whenever a touch is turned
 * down here before it became a pan, and when the touch is cancelled. See
 * `CanActivate` and `YieldEarly` for the other two.
 */
export function useDirectionalPan(
  direction: 'horizontal' | 'vertical',
  config: DirectionConfig,
  canActivate: CanActivate,
  onReject?: () => void,
  yieldEarly?: YieldEarly
): DirectionCallbacks {
  const touchStart = useSharedValue<TouchStart | null>(null);
  const decided = useSharedValue(false);
  const reject = useCallback(
    (handlerTag: number) => {
      'worklet';
      decided.value = true;
      GestureStateManager.fail(handlerTag);
      onReject?.();
    },
    [decided, onReject]
  );

  return useMemo<DirectionCallbacks>(
    () => ({
      onTouchesDown: (event) => {
        'worklet';
        if (event.allTouches.length !== 1) {
          // Reject a multi-finger start or a centroid jump before the axis
          // locks. An active pan handles additional fingers itself.
          if (
            !decided.value ||
            event.changedTouches.length === event.allTouches.length
          ) {
            reject(event.handlerTag);
          }
          return;
        }
        const touch = event.allTouches[0]!;
        touchStart.value = {
          id: touch.id,
          x: touch.absoluteX,
          y: touch.absoluteY,
        };
        decided.value = false;
      },
      onTouchesMove: (event) => {
        'worklet';
        if (decided.value) return;
        const start = touchStart.value;
        const touch = event.allTouches.find((value) => value.id === start?.id);
        if (!start || !touch) return reject(event.handlerTag);
        // Window coordinates remain stable as the header/list moves underneath
        // the finger, including while catching a fling or a scroll-to-top.
        const dx = touch.absoluteX - start.x;
        const dy = touch.absoluteY - start.y;
        if (yieldEarly?.(dx, dy, start.x)) return reject(event.handlerTag);
        const next = resolvePanDirection(dx, dy, config);
        if (next === 'undecided') return;
        if (next === direction && canActivate(dy, dx, start.x)) {
          decided.value = true;
          GestureStateManager.activate(event.handlerTag);
        } else {
          reject(event.handlerTag);
        }
      },
      onTouchesUp: (event) => {
        'worklet';
        // Release an undecided tap without starting an animation or refresh.
        if (!decided.value) reject(event.handlerTag);
      },
      onTouchesCancel: () => {
        'worklet';
        decided.value = true;
        onReject?.();
        // RNGH owns cancellation/finalization of an already active pan.
      },
    }),
    [
      canActivate,
      config,
      decided,
      direction,
      onReject,
      reject,
      touchStart,
      yieldEarly,
    ]
  );
}
