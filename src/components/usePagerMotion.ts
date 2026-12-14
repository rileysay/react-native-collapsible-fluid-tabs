import { useEffect } from 'react';
import { Platform } from 'react-native';
import {
  cancelAnimation,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { runOnUISync } from 'react-native-worklets';

export function usePagerMotion(
  startIndex: number,
  tabCount: number,
  layoutWidth: number
) {
  const activeIndex = useSharedValue(startIndex);
  const translateX = useSharedValue(-startIndex * layoutWidth);
  const isPanning = useSharedValue(false);
  const nativePaging = useSharedValue(false);
  const pageWidth = useSharedValue(layoutWidth);
  useEffect(() => {
    const resizePager = () => {
      'worklet';
      pageWidth.value = layoutWidth;
      cancelAnimation(translateX);
      translateX.value = -activeIndex.value * layoutWidth;
      // Translation events belong to the previous layout until this finger
      // lifts. Ignore that gesture instead of jumping back to its old origin.
      isPanning.value = false;
      nativePaging.value = false;
    };
    if (Platform.OS === 'web') resizePager();
    else runOnUISync(resizePager);
  }, [
    layoutWidth,
    activeIndex,
    pageWidth,
    translateX,
    isPanning,
    nativePaging,
  ]);

  const reduceMotion = useReducedMotion();
  const reduceMotionSV = useSharedValue(reduceMotion);
  useEffect(() => {
    reduceMotionSV.value = reduceMotion;
  }, [reduceMotion, reduceMotionSV]);

  // A swipe can carry the row past either end. Expose the full position
  // to nested pagers and the bounded position to the tab bar.
  const pagerPosition = useDerivedValue(() => {
    'worklet';
    return pageWidth.value > 0
      ? -translateX.value / pageWidth.value
      : activeIndex.value;
  });
  const pagerOffset = useDerivedValue(() => {
    'worklet';
    return Math.max(0, Math.min(pagerPosition.value, tabCount - 1));
  });

  return {
    activeIndex,
    translateX,
    pageWidth,
    isPanning,
    nativePaging,
    reduceMotion,
    reduceMotionSV,
    pagerPosition,
    pagerOffset,
  };
}

export type PagerMotion = ReturnType<typeof usePagerMotion>;
