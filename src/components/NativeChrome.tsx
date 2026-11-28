import React, { createContext, forwardRef, useContext, useMemo, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, type ScrollViewProps } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { useTabIndex, useTabsContext } from '../context';

type ChromeValue = {
  chrome: ReactNode;
  width: number;
  pagerTranslateX: SharedValue<number>;
};

// Each page hosts the same chrome inside its native scroll view. This makes
// touches on header controls genuine UIScrollView touches, including flings.
export const NativeChromeContext = createContext<ChromeValue | null>(null);

function IOSChrome() {
  const value = useContext(NativeChromeContext);
  const ctx = useTabsContext();
  const index = useTabIndex();
  // Follow observed native events, including programmatic scrolling and bounce.
  // Logical page offsets can intentionally lead UIKit during tab alignment.
  const pageY = ctx.nativeScrollY[index];
  const headerHeight = ctx.headerHeight;
  const pinnedTotal = ctx.pinnedHeaderHeight + ctx.topInset;
  const tabBarHeight = ctx.tabBarHeight;
  const width = value?.width ?? 0;
  const pagerTranslateX = value?.pagerTranslateX;
  const style = useAnimatedStyle(() => ({
    // Keep the layout frame at the content origin. Moving top/height with the
    // offset would change contentSize and move the scroll boundary itself.
    height: pinnedTotal + headerHeight.value + tabBarHeight,
    transform: [
      // Cancel the exact parent transform in the same frame. The tab pill's
      // fractional pagerOffset is published by a separate reaction and clamps
      // at the first/last page; using it here makes chrome lag behind a swipe.
      { translateX: -(pagerTranslateX?.value ?? -index * width) - index * width },
      { translateY: pageY?.value ?? 0 },
    ],
  }));

  if (!value) return null;
  return (
    <Animated.View
      collapsable={false}
      pointerEvents="box-none"
      style={[styles.chrome, { width }, style]}>
      {value.chrome}
    </Animated.View>
  );
}

export function NativeChrome() {
  return Platform.OS === 'ios' ? <IOSChrome /> : null;
}

type NativeScrollProps = React.ComponentPropsWithRef<typeof ScrollView>;

export const NativeChromeScrollView = forwardRef<React.ComponentRef<typeof ScrollView>, ScrollViewProps>(
  function NativeChromeScrollView(props, ref) {
    if (Platform.OS !== 'ios') return <ScrollView {...props} ref={ref} />;
    return (
      <ScrollView {...props} ref={ref} removeClippedSubviews={false}>
        {props.children}
        <NativeChrome />
      </ScrollView>
    );
  }
);

// Preserve caller refs, native events, RefreshControl and list bookkeeping.
// The wrapper is stable so ordinary renders never remount the native scroller.
export function useNativeChromeScrollComponent(
  render?: (props: NativeScrollProps) => React.ReactElement
) {
  return useMemo(() => {
    if (Platform.OS !== 'ios') return render;
    if (!render) return (props: NativeScrollProps) => <NativeChromeScrollView {...props} />;
    return (props: NativeScrollProps) => render({
      ...props,
      removeClippedSubviews: false,
      children: <>{props.children}<NativeChrome /></>,
    });
  }, [render]);
}

const styles = StyleSheet.create({
  chrome: { position: 'absolute', top: 0, left: 0, zIndex: 1000, overflow: 'visible' },
});
