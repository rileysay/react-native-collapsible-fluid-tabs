import { HeaderSpacer } from './InitialLayout';
import React, { forwardRef, useImperativeHandle } from 'react';
import {
  Platform,
  type ScrollViewProps,
  type ScrollView as RNScrollView,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useTabIndex, useTabsContext } from '../context';
import { FOOTER_GAP } from '../constants';
import { useAutoRefreshControl } from './useAutoRefreshControl';
import { useTrackedScrollRef } from './useTrackedScrollRef';
import { useListScrollMetrics } from './useListScrollMetrics';
import { NativeChrome } from './NativeChrome';
import { SingleHeaderPage } from './SingleHeader';

// On web the browser scroll view should stay a plain DOM scroller; wrapping it
// in a Native GestureDetector steals horizontal pointer drags from the pager.
const USE_DIRECT_WEB_SCROLL = Platform.OS === 'web';
// Host the list's Native gesture on its scrollable component.
const ListDetector = GestureDetector;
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
      minContentHeight,
      onScrollBeginDrag,
      onLayout,
      onContentSizeChange,
      onMomentumScrollBegin,
      onMomentumScrollEnd,
      ...scrollProps
    } = props;
    const ctx = useTabsContext();
    const index = useTabIndex();
    const scrollMetrics = useListScrollMetrics(ctx.listScrollMetrics[index]!, {
      onLayout,
      onContentSizeChange,
      scrollEnabled: props.scrollEnabled,
      decelerationRate: props.decelerationRate,
    });
    const {
      listRefs,
      listMounted,
      scrollHandlers,
      listNativeGestures,
      headerHeight,
      pinnedHeaderHeight,
      topInset,
      tabBarHeight,
      bottomInset,
      minPageContentHeight,
    } = ctx;

    const ref = listRefs[index] as React.Ref<NativeScrollViewRef>;
    const trackedRef = useTrackedScrollRef(listRefs[index], listMounted[index]);
    const scrollHandler = scrollHandlers[index];
    const nativeGesture = listNativeGestures[index];
    const refreshControl = useAutoRefreshControl(
      props.refreshControl,
      nativeGesture
    );

    useImperativeHandle(
      forwardedRef,
      () =>
        (ref as unknown as React.MutableRefObject<NativeScrollViewRef>)
          .current!,
      [ref]
    );

    const headerSpacerStyle = useAnimatedStyle(() => ({
      height: headerHeight.value + pinnedHeaderHeight + topInset + tabBarHeight,
    }));

    // Static per layout (no shared values), so a plain View — an animated
    // style here would register a do-nothing Reanimated mapper per page.
    // The container's bottom inset + breathing room. That inset is the safe
    // area, and the height of any tab bar drawn over the bottom of the pages.
    const footerSpacerHeight = bottomInset + FOOTER_GAP;

    const minHeight = minContentHeight ?? minPageContentHeight;

    const contentContainerStyle = [{ minHeight }, props.contentContainerStyle];

    const AnimatedScrollView =
      Animated.ScrollView as unknown as React.ComponentType<any>;

    // Reanimated inserts momentum listeners while filtering onScroll. Append
    // supplied callbacks after it; an undefined prop would disable its listener.
    const scrollView = (
      <AnimatedScrollView
        {...scrollProps}
        removeClippedSubviews={
          Platform.OS === 'ios' ? false : scrollProps.removeClippedSubviews
        }
        ref={trackedRef}
        refreshControl={refreshControl}
        onScroll={scrollHandler}
        {...(onScrollBeginDrag ? { onScrollBeginDrag } : {})}
        {...(onMomentumScrollBegin ? { onMomentumScrollBegin } : {})}
        {...(onMomentumScrollEnd ? { onMomentumScrollEnd } : {})}
        scrollEventThrottle={1}
        {...scrollMetrics}
        scrollToOverflowEnabled={
          props.scrollToOverflowEnabled ??
          (Platform.OS === 'ios' && ctx.pullDownBehavior === 'stretch')
        }
        overScrollMode={props.overScrollMode ?? 'never'}
        directionalLockEnabled={props.directionalLockEnabled ?? true}
        nestedScrollEnabled={props.nestedScrollEnabled ?? true}
        showsVerticalScrollIndicator={
          props.showsVerticalScrollIndicator ?? false
        }
        contentContainerStyle={contentContainerStyle}
        stickyHeaderIndices={props.stickyHeaderIndices?.map(
          (childIndex) => childIndex + 1
        )}
      >
        <HeaderSpacer style={headerSpacerStyle} />
        {props.children}
        <View style={{ height: footerSpacerHeight }} />
        <NativeChrome />
      </AnimatedScrollView>
    );

    if (USE_DIRECT_WEB_SCROLL) return scrollView;

    return (
      <SingleHeaderPage>
        <ListDetector gesture={nativeGesture}>{scrollView}</ListDetector>
      </SingleHeaderPage>
    );
  }
);
