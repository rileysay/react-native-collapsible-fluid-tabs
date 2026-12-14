import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import type { FlashListProps, FlashListRef } from '@shopify/flash-list';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { NativeChromeScrollView } from './NativeChrome';
import { SingleHeaderPage } from './SingleHeader';
import { useTabList } from './useTabScroll';

// @shopify/flash-list is an optional peer: the require lives in a try/catch so
// Metro treats it as an optional dependency (`allowOptionalDependencies`, on
// by default in Expo / RN CLI configs) and consumers without it installed can
// still import the library. Only rendering Tabs.FlashList requires it.
//
// The animated component is created once at module load. It wraps FlashList so
// reanimated's UI-thread scroll handler can attach via onScroll, matching the
// FlatList/ScrollView/LegendList path. Doing this per-render would recreate
// the class every render.
let AnimatedFlashList: React.ComponentType<any> | null = null;
try {
  AnimatedFlashList = Animated.createAnimatedComponent(
    require('@shopify/flash-list').FlashList as React.ComponentType<any>
  ) as unknown as React.ComponentType<any>;
} catch {
  // Left null; Tabs.FlashList throws a descriptive error when rendered.
}

export type TabsFlashListProps<T> = Omit<
  FlashListProps<T>,
  'onScroll' | 'scrollEventThrottle' | 'ref' | 'renderScrollComponent'
> & {
  minContentHeight?: number;
};

function TabsFlashListInner<T>(
  props: TabsFlashListProps<T>,
  forwardedRef: React.Ref<FlashListRef<T>>
) {
  if (!AnimatedFlashList) {
    throw new Error(
      '[collapsible-fluid-tabs] Tabs.FlashList requires the optional peer dependency @shopify/flash-list. Install it with: npm install @shopify/flash-list'
    );
  }
  const { trackedRef, nativeGesture, listProps } = useTabList(props);
  const flashRef = useRef<FlashListRef<T>>(null);
  useImperativeHandle(forwardedRef, () => flashRef.current!, []);

  // FlashList v2 wraps its ScrollView in a non-scrolling View. Attach the
  // native gesture and the pager's animated ref directly to the inner scroller.
  const renderScrollComponent = useMemo(
    () =>
      // eslint-disable-next-line react/no-unstable-nested-components -- identity is stable (memoized on [nativeGesture, trackedRef]); FlashList's renderScrollComponent API has no way to thread those values through as props from module scope
      function FlashScroll({
        ref: flashScrollRef,
        ...scrollProps
      }: {
        ref?: React.Ref<unknown>;
      }) {
        const setRef = React.useCallback(
          (node: unknown) => {
            if (typeof flashScrollRef === 'function') flashScrollRef(node);
            else if (flashScrollRef) flashScrollRef.current = node;
            trackedRef(node);
          },
          [flashScrollRef]
        );
        const scrollView = (
          <NativeChromeScrollView {...scrollProps} ref={setRef} />
        );

        if (Platform.OS === 'web') return scrollView;

        return (
          <SingleHeaderPage>
            <GestureDetector gesture={nativeGesture}>
              {scrollView}
            </GestureDetector>
          </SingleHeaderPage>
        );
      },
    [nativeGesture, trackedRef]
  );

  return (
    <AnimatedFlashList
      {...listProps}
      ref={flashRef}
      renderScrollComponent={renderScrollComponent}
    />
  );
}

export const FlashList = forwardRef(TabsFlashListInner) as <T>(
  props: TabsFlashListProps<T> & { ref?: React.Ref<FlashListRef<T>> }
) => React.ReactElement;
