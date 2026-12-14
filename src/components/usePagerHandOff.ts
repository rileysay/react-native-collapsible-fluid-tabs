import { useCallback, useLayoutEffect, useState } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import type {
  ContainerProps,
  InternalTabsContextValue,
  SwipeAttempt,
} from '../types';
import { hasPageToward } from '../utils/paging';

type TakesSwipe = (swipe: SwipeAttempt) => boolean;

/**
 * Which sideways swipes this pager takes when pagers are nested, one in a
 * page of another. Each pager that sees a touch asks once the touch is seen
 * to be a sideways swipe, and no more than one of them says yes.
 *
 * A pager takes a swipe when no pager in one of its own pages takes it and
 * its canSwipe, if it has one, allows it. A pager that sits in a page of
 * another takes it only when all of these hold as well:
 *
 * - The finger came down on it: `sawTouch` is true while its pan has a touch
 *   that it has not turned down (see the pan's onTouchesDown).
 * - The pager it sits in is on that page, or on its way to it, and so on
 *   outwards. This goes by where each pager is heading, not by whether it has
 *   stopped moving. A pager goes on settling for a while after it is let go,
 *   and a second swipe made in that time is meant for the page arriving.
 * - It has a tab that way, or no pager it sits in has a page that way either.
 *   So a swipe back from its first tab, or on from its last, goes to the
 *   pager around it when that one can move, and otherwise stays here, where
 *   the page stretches past its end as it does in a pager on its own.
 *
 * What a pager turns down is left to the pager it sits in, which takes it by
 * the same rule. A pager learns of the pagers in its pages as they register
 * with it, and each of those answers for the pagers in its own pages too.
 */
export function usePagerHandOff({
  parentContext,
  pageIndex,
  tabCount,
  activeIndex,
  isPanning,
  swipeEnabled,
  canSwipe,
}: {
  parentContext: InternalTabsContextValue | null;
  pageIndex: number;
  tabCount: number;
  activeIndex: SharedValue<number>;
  isPanning: SharedValue<boolean>;
  swipeEnabled: boolean;
  canSwipe: ContainerProps['canSwipe'];
}) {
  // Kept as state because the worklets below are made anew from it, and the
  // pan with them. It changes when a pager in a page mounts or goes, or is
  // given a new canSwipe.
  const [nestedPagers, setNestedPagers] = useState<TakesSwipe[]>([]);
  const registerNestedPager = useCallback((takesSwipe: TakesSwipe) => {
    setNestedPagers((current) => [...current, takesSwipe]);
    return () =>
      setNestedPagers((current) =>
        current.filter((other) => other !== takesSwipe)
      );
  }, []);

  const sawTouch = useSharedValue(false);
  const parentHeadsToPage = parentContext?.headsToPage;
  const parentCanMoveToward = parentContext?.canMoveToward;

  const headsToPage = useCallback(
    (index: number) => {
      'worklet';
      return (
        activeIndex.value === index &&
        (!parentHeadsToPage || parentHeadsToPage(pageIndex))
      );
    },
    [activeIndex, parentHeadsToPage, pageIndex]
  );
  // A pager whose swipes are turned off has no page a swipe could go to.
  const canMoveToward = useCallback(
    (translationX: number) => {
      'worklet';
      return (
        (swipeEnabled &&
          hasPageToward(activeIndex.value, tabCount, translationX)) ||
        (!!parentCanMoveToward && parentCanMoveToward(translationX))
      );
    },
    [swipeEnabled, activeIndex, tabCount, parentCanMoveToward]
  );

  const nestedTakeSwipe = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      for (let i = 0; i < nestedPagers.length; i++) {
        if (nestedPagers[i]!(swipe)) return true;
      }
      return false;
    },
    [nestedPagers]
  );
  // The rest of the rule: what this pager takes of the swipes the pagers in
  // its pages leave it.
  const takesOwnSwipe = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      if (parentHeadsToPage && parentCanMoveToward) {
        if (!sawTouch.value || !parentHeadsToPage(pageIndex)) return false;
        if (
          !hasPageToward(activeIndex.value, tabCount, swipe.translationX) &&
          parentCanMoveToward(swipe.translationX)
        ) {
          return false;
        }
      }
      return !canSwipe || canSwipe(swipe);
    },
    [
      parentHeadsToPage,
      parentCanMoveToward,
      sawTouch,
      pageIndex,
      activeIndex,
      tabCount,
      canSwipe,
    ]
  );
  const takesSwipe = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      return !nestedTakeSwipe(swipe) && takesOwnSwipe(swipe);
    },
    [nestedTakeSwipe, takesOwnSwipe]
  );
  // What the pager this one sits in is told: whether the swipe is taken here
  // or further in. One already moving a swipe has taken it, whatever the rule
  // makes of the touch by the time the outer pager comes to ask.
  const takesSwipeWithin = useCallback(
    (swipe: SwipeAttempt) => {
      'worklet';
      return isPanning.value || nestedTakeSwipe(swipe) || takesOwnSwipe(swipe);
    },
    [isPanning, nestedTakeSwipe, takesOwnSwipe]
  );
  const registerWithParent = parentContext?.registerNestedPager;
  useLayoutEffect(
    () => registerWithParent?.(takesSwipeWithin),
    [registerWithParent, takesSwipeWithin]
  );

  return {
    sawTouch,
    takesSwipe,
    takesSwipeWithin,
    registerNestedPager,
    headsToPage,
    canMoveToward,
  };
}
