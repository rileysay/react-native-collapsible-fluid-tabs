import React, { forwardRef, useImperativeHandle } from 'react';
import {
  Platform,
  type ScrollViewProps,
  type ScrollView as RNScrollView,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { HeaderSpacer } from './InitialLayout';
import { NativeChrome } from './NativeChrome';
import { SingleHeaderPage } from './SingleHeader';
import { useTabScroll } from './useTabScroll';

type NativeScrollViewRef = React.ComponentRef<typeof RNScrollView>;

export type TabsScrollViewProps = Omit<
  ScrollViewProps,
  'onScroll' | 'scrollEventThrottle' | 'ref'
> & {
  children?: React.ReactNode;
  minContentHeight?: number;
};

// Preserve the public props alias in emitted declarations. Inferred forwardRef
// output expands strict RN types into private, unresolvable types_generated paths.
export const ScrollView: React.ForwardRefExoticComponent<
  TabsScrollViewProps & React.RefAttributes<NativeScrollViewRef>
> = forwardRef<NativeScrollViewRef, TabsScrollViewProps>(
  function TabsScrollViewInner(props, forwardedRef) {
    const {
      ref,
      trackedRef,
      nativeGesture,
      headerSpacerStyle,
      footerSpacerHeight,
      scrollProps,
    } = useTabScroll(props);
    useImperativeHandle(forwardedRef, () => ref.current!, [ref]);

    const scrollView = (
      <Animated.ScrollView
        {...scrollProps}
        removeClippedSubviews={
          Platform.OS === 'ios' ? false : scrollProps.removeClippedSubviews
        }
        ref={trackedRef}
        stickyHeaderIndices={props.stickyHeaderIndices?.map(
          (childIndex) => childIndex + 1
        )}
      >
        <HeaderSpacer style={headerSpacerStyle} />
        {props.children}
        <View style={{ height: footerSpacerHeight }} />
        <NativeChrome />
      </Animated.ScrollView>
    );

    if (Platform.OS === 'web') return scrollView;

    return (
      <SingleHeaderPage>
        <GestureDetector gesture={nativeGesture}>{scrollView}</GestureDetector>
      </SingleHeaderPage>
    );
  }
);
