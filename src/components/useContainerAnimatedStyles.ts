import {
  useAnimatedStyle,
  useDerivedValue,
  type SharedValue,
} from 'react-native-reanimated';

import type { InternalTabsContextValue } from '../types';
import { collapseTranslateY, getHeaderScrollOffset } from '../utils/paging';

/** How the row of pages and the collapsible header move with the scroll. */
export function useContainerAnimatedStyles(
  {
    scrollY,
    activeIndex,
    perPageScrollY,
    scrollToTopIndex,
    scrollToTopOffset,
    usesCustomPullSV,
    pullDownBehavior,
    headerHeight,
    minHeaderHeight,
  }: InternalTabsContextValue,
  translateX: SharedValue<number>
) {
  const tabCount = perPageScrollY.length;

  // How far a custom pull has carried the pages down is a value of its own, so
  // this style, which moves the whole row of pages, is redone when the row
  // moves and not on every scroll event.
  const pagerPullY = useDerivedValue(() => {
    'worklet';
    if (!usesCustomPullSV.value) return 0;
    const offset = getHeaderScrollOffset(
      activeIndex.value,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex.value,
      scrollToTopOffset.value
    );
    return offset < 0 ? -offset : 0;
  });
  const pagerStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [
        { translateX: translateX.value },
        { translateY: pagerPullY.value },
      ],
    };
  });

  const stretch = pullDownBehavior === 'stretch';
  // The header's position is a value of its own. Once the header has folded
  // away it stops changing, and the style is left alone for the rest of the
  // scroll.
  const collapsibleHeaderY = useDerivedValue(() => {
    'worklet';
    // Until the header height is known (measured via onLayout, or seeded by
    // estimatedHeaderHeight) hold the header at rest. Collapsing against a zero
    // height would let the very first scroll nudge the header before the list
    // spacer below has reserved the real space, producing a one-frame jump.
    if (headerHeight.value <= 0) return 0;
    const offset = getHeaderScrollOffset(
      activeIndex.value,
      tabCount,
      perPageScrollY,
      scrollY,
      scrollToTopIndex.value,
      scrollToTopOffset.value
    );
    return collapseTranslateY(
      offset,
      headerHeight.value,
      stretch,
      minHeaderHeight
    );
  });
  const collapsibleHeaderStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ translateY: collapsibleHeaderY.value }] };
  });

  return { pagerPullY, pagerStyle, collapsibleHeaderStyle };
}
