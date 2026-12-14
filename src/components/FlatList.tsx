import React, { forwardRef, useLayoutEffect, useImperativeHandle } from 'react';
import {
  Platform,
  type FlatListProps,
  type FlatList as RNFlatList,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { useNativeChromeScrollComponent } from './NativeChrome';
import {
  useSingleHeader,
  useSingleHeaderScrollComponent,
} from './SingleHeader';
import { useTabList } from './useTabScroll';

// Reanimated's FlatList type rejects some valid RN props, including CellRendererComponent.
const AnimatedFlatList = Animated.FlatList as React.ComponentType<any>;

export type TabsFlatListProps<T> = Omit<
  FlatListProps<T>,
  'onScroll' | 'scrollEventThrottle' | 'ref'
> & {
  minContentHeight?: number;
};

function TabsFlatListInner<T>(
  props: TabsFlatListProps<T>,
  forwardedRef: React.Ref<RNFlatList<T>>
) {
  const { ref, trackedRef, nativeGesture, listProps } = useTabList(props);
  const { refreshControl } = listProps;

  // Android replaces the inner native scroll view when its refresh wrapper
  // changes, while the outer FlatList ref stays attached. Refresh the animated
  // ref's cached native handle so UI-thread scrollTo targets the new view too.
  useLayoutEffect(() => {
    if (Platform.OS === 'android' && ref.current) {
      ref(ref.current);
    }
  }, [ref, refreshControl]);

  useImperativeHandle(forwardedRef, () => ref.current!, [ref]);

  const renderScrollComponent = useSingleHeaderScrollComponent(
    useNativeChromeScrollComponent(listProps.renderScrollComponent),
    nativeGesture
  );
  // With the header in the native host, the list's detector is already
  // inside renderScrollComponent, under the page that registers it.
  const singleHeader = useSingleHeader();
  const list = (
    <AnimatedFlatList
      {...listProps}
      renderScrollComponent={renderScrollComponent}
      removeClippedSubviews={
        Platform.OS === 'ios' ? false : listProps.removeClippedSubviews
      }
      ref={trackedRef}
    />
  );

  if (Platform.OS === 'web' || singleHeader) return list;

  return <GestureDetector gesture={nativeGesture}>{list}</GestureDetector>;
}

export const FlatList = forwardRef(TabsFlatListInner) as <T>(
  props: TabsFlatListProps<T> & { ref?: React.Ref<RNFlatList<T>> }
) => React.ReactElement;
