import { useMemo } from 'react';
import {
  GestureStateManager,
  type usePanGesture,
} from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';

import {
  resolvePanDirection,
  type DirectionConfig,
  type PanDirection,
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
  direction: 'horizontal' | 'vertical' | 'down',
  config: DirectionConfig,
  canActivate?: CanActivate,
  onReject?: () => void,
  yieldEarly?: YieldEarly
): DirectionCallbacks {
  const touchStart = useSharedValue<TouchStart | null>(null);
  const decision = useSharedValue<PanDirection | 'rejected'>('undecided');

  return useMemo<DirectionCallbacks>(
    () => ({
      onTouchesDown: (event) => {
        'worklet';
        if (event.allTouches.length !== 1) {
          // An extra finger must not choose an axis by moving the centroid.
          // Once active, the pan itself handles pointer changes.
          //
          // Fingers that all land at once start a new touch too, which is
          // turned down the same way. Only one still undecided used to be, and
          // what was left of the last touch is never undecided, so such a
          // touch was left waiting until the fingers lifted, and every list
          // waiting on this recognizer with it.
          if (
            decision.value === 'undecided' ||
            event.changedTouches.length === event.allTouches.length
          ) {
            decision.value = 'rejected';
            GestureStateManager.fail(event.handlerTag);
            onReject?.();
          }
          return;
        }
        const touch = event.allTouches[0]!;
        touchStart.value = {
          id: touch.id,
          x: touch.absoluteX,
          y: touch.absoluteY,
        };
        decision.value = 'undecided';
      },
      onTouchesMove: (event) => {
        'worklet';
        if (decision.value !== 'undecided') return;
        const start = touchStart.value;
        const touch = event.allTouches.find((value) => value.id === start?.id);
        if (!start || !touch) {
          decision.value = 'rejected';
          GestureStateManager.fail(event.handlerTag);
          onReject?.();
          return;
        }
        // Window coordinates remain stable as the header/list moves underneath
        // the finger, including while catching a fling or a scroll-to-top.
        const dy = touch.absoluteY - start.y;
        if (yieldEarly?.(touch.absoluteX - start.x, dy, start.x)) {
          decision.value = 'vertical';
          GestureStateManager.fail(event.handlerTag);
          onReject?.();
          return;
        }
        const next = resolvePanDirection(touch.absoluteX - start.x, dy, config);
        if (next === 'undecided') return;
        decision.value = next;
        const matches =
          direction === 'horizontal'
            ? next === 'horizontal'
            : next === 'vertical' && (direction === 'vertical' || dy > 0);
        // The sideways travel and where the touch started are passed too, for
        // a pager's canSwipe.
        if (
          matches &&
          (!canActivate || canActivate(dy, touch.absoluteX - start.x, start.x))
        ) {
          GestureStateManager.activate(event.handlerTag);
        } else {
          GestureStateManager.fail(event.handlerTag);
          onReject?.();
        }
      },
      onTouchesUp: (event) => {
        'worklet';
        // Release an undecided tap without starting an animation or refresh.
        if (decision.value === 'undecided') {
          decision.value = 'rejected';
          GestureStateManager.fail(event.handlerTag);
          onReject?.();
        }
      },
      onTouchesCancel: () => {
        'worklet';
        decision.value = 'rejected';
        onReject?.();
        // RNGH owns cancellation/finalization of an already active pan.
      },
    }),
    [canActivate, config, decision, direction, onReject, touchStart, yieldEarly]
  );
}
