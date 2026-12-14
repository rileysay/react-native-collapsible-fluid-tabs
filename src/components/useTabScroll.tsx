import { useCallback, useMemo, type ComponentProps } from 'react';
import { Platform, View, type ScrollViewProps } from 'react-native';
import { useAnimatedStyle } from 'react-native-reanimated';

import { FOOTER_GAP } from '../constants';
import { useTabIndex, useTabsContext } from '../context';
import { renderListComponent } from '../utils/renderListComponent';
import { setScrollRef } from '../utils/scrollRef';
import { HeaderSpacer } from './InitialLayout';
import {
  useAutoRefreshControl,
  type RefreshShorthand,
} from './useAutoRefreshControl';
import { useListScrollMetrics } from './useListScrollMetrics';

type ScrollProps = Pick<
  ScrollViewProps,
  | 'contentContainerStyle'
  | 'decelerationRate'
  | 'directionalLockEnabled'
  | 'nestedScrollEnabled'
  | 'onContentSizeChange'
  | 'onLayout'
  | 'onMomentumScrollBegin'
  | 'onMomentumScrollEnd'
  | 'onScrollBeginDrag'
  | 'overScrollMode'
  | 'refreshControl'
  | 'scrollEnabled'
  | 'scrollToOverflowEnabled'
  | 'showsVerticalScrollIndicator'
> & { minContentHeight?: number };

type HeaderStyle = ComponentProps<typeof HeaderSpacer>['style'];

/** Shared scrolling behavior. Each adapter attaches the ref and gesture to its actual scroller. */
export function useTabScroll<P extends ScrollProps>(
  props: P,
  refresh?: RefreshShorthand
) {
  const {
    minContentHeight,
    onScrollBeginDrag,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    ...rest
  } = props;
  const ctx = useTabsContext();
  const index = useTabIndex();
  const metrics = useListScrollMetrics(ctx.listScrollMetrics[index]!, props);
  const ref = ctx.listRefs[index]!;
  const mounted = ctx.listMounted[index];
  const trackedRef = useCallback(
    (instance: unknown) => {
      if (ref && mounted) setScrollRef(ref, mounted, instance);
    },
    [mounted, ref]
  );
  const nativeGesture = ctx.listNativeGestures[index];
  const refreshControl = useAutoRefreshControl(
    props.refreshControl,
    nativeGesture,
    refresh
  );

  const { headerHeight, pinnedHeaderHeight, topInset, tabBarHeight } = ctx;
  const headerSpacerStyle = useAnimatedStyle(() => ({
    height: headerHeight.value + pinnedHeaderHeight + topInset + tabBarHeight,
  }));
  const minHeight = minContentHeight ?? ctx.minPageContentHeight;

  return {
    ref,
    trackedRef,
    nativeGesture,
    headerSpacerStyle: headerSpacerStyle as HeaderStyle,
    footerSpacerHeight: ctx.bottomInset + FOOTER_GAP,
    scrollProps: {
      ...rest,
      refreshControl,
      onScroll: ctx.scrollHandlers[index],
      // Reanimated installs listeners while processing onScroll. Append user
      // callbacks after it and never overwrite a listener with undefined.
      ...(onScrollBeginDrag ? { onScrollBeginDrag } : {}),
      ...(onMomentumScrollBegin ? { onMomentumScrollBegin } : {}),
      ...(onMomentumScrollEnd ? { onMomentumScrollEnd } : {}),
      scrollEventThrottle: 1,
      ...metrics,
      scrollToOverflowEnabled:
        props.scrollToOverflowEnabled ??
        (Platform.OS === 'ios' && ctx.pullDownBehavior === 'stretch'),
      overScrollMode: props.overScrollMode ?? 'never',
      directionalLockEnabled: props.directionalLockEnabled ?? true,
      nestedScrollEnabled: props.nestedScrollEnabled ?? true,
      showsVerticalScrollIndicator: props.showsVerticalScrollIndicator ?? false,
      contentContainerStyle: [
        { minHeight },
        props.contentContainerStyle,
      ] as ScrollViewProps['contentContainerStyle'],
    },
  };
}

type ListProps = ScrollProps &
  RefreshShorthand & {
    ListHeaderComponent?: unknown;
    ListFooterComponent?: unknown;
  };

/** Virtualized lists host the page spacers alongside the caller's header and footer. */
export function useTabList<P extends ListProps>(props: P) {
  const {
    onRefresh,
    refreshing,
    progressViewOffset,
    ListHeaderComponent: header,
    ListFooterComponent: footer,
    ...rest
  } = props;
  const { headerSpacerStyle, footerSpacerHeight, scrollProps, ...bindings } =
    useTabScroll(rest, { onRefresh, refreshing, progressViewOffset });

  const ListHeaderComponent = useMemo(
    () => (
      <>
        <HeaderSpacer style={headerSpacerStyle} />
        {renderListComponent(header)}
      </>
    ),
    [headerSpacerStyle, header]
  );
  const ListFooterComponent = useMemo(
    () => (
      <>
        {renderListComponent(footer)}
        <View style={{ height: footerSpacerHeight }} />
      </>
    ),
    [footer, footerSpacerHeight]
  );
  return {
    ...bindings,
    listProps: { ...scrollProps, ListHeaderComponent, ListFooterComponent },
  };
}
