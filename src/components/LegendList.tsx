import React, { useMemo } from 'react';
import { Platform } from 'react-native';
import type { LegendListRef } from '@legendapp/list/react-native';
import type {
  AnimatedLegendListProps,
  AnimatedLegendListSharedValues,
} from '@legendapp/list/reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { useNativeChromeScrollComponent } from './NativeChrome';
import {
  useSingleHeader,
  useSingleHeaderScrollComponent,
} from './SingleHeader';
import { useTabList } from './useTabScroll';

function renderWebScrollComponent(
  props: React.ComponentProps<typeof Animated.ScrollView>
) {
  // LegendList 3.3 passes 0 to its internal scroller. React Native Web treats
  // that as start/end-only events, leaving virtualization behind while moving.
  // Override it at the actual scroller; the list's public throttle is separate.
  return <Animated.ScrollView {...props} scrollEventThrottle={1} />;
}

// @legendapp/list is an optional peer: the require lives in a try/catch so
// Metro treats it as an optional dependency (`allowOptionalDependencies`, on
// by default in Expo / RN CLI configs) and consumers without it installed can
// still import the library. Only rendering Tabs.LegendList requires it.
let AnimatedLegendList: React.ComponentType<any> | null = null;
try {
  AnimatedLegendList = require('@legendapp/list/reanimated').AnimatedLegendList;
} catch {
  // Left null; Tabs.LegendList throws a descriptive error when rendered.
}

export type TabsLegendListProps<T> = Omit<
  AnimatedLegendListProps<T>,
  'onScroll' | 'scrollEventThrottle' | 'refScrollView' | 'sharedValues'
> & {
  ref?: React.Ref<LegendListRef>;
  /** Observe scroll offset with useCollapsibleHeader; other list-state outputs can be supplied here. */
  sharedValues?: Omit<AnimatedLegendListSharedValues, 'scrollOffset'>;
  /**
   * Optional minimum content height. Defaults to the container's
   * `minPageContentHeight` (container height + measured header height).
   */
  minContentHeight?: number;
};

export function LegendList<T>(props: TabsLegendListProps<T>) {
  if (!AnimatedLegendList) {
    throw new Error(
      '[collapsible-fluid-tabs] Tabs.LegendList requires the optional peer dependency @legendapp/list. Install it with: npm install @legendapp/list'
    );
  }
  const { trackedRef, nativeGesture, listProps } = useTabList(props);
  const userSharedValues = props.sharedValues;
  // LegendList's scrollOffset output installs its own native listener and JS
  // initialization write. Sharing our page value with it bypasses the pager's
  // ownership guard: delayed scroll events can rewind a header drag or glide.
  // Keep onScroll as the only writer of native offsets. LegendList retains
  // its own internal offset when it needs one for sticky items.
  const sharedValues = useMemo(
    () =>
      userSharedValues
        ? { ...userSharedValues, scrollOffset: undefined }
        : undefined,
    [userSharedValues]
  );

  // LegendList's web scroller is a DOM div with overflow:auto. Without a
  // bounded height it grows with its content, so the mouse wheel has nothing
  // to scroll. v3 requires a fixed height, flex:1, or useWindowScroll.
  // https://legendapp.com/open-source/list/v3/guides/
  const style = [
    { flex: 1, minHeight: 0, height: '100%' as const },
    listProps.style,
  ];

  const renderScrollComponent = useSingleHeaderScrollComponent(
    useNativeChromeScrollComponent(
      listProps.renderScrollComponent ??
        (Platform.OS === 'web' ? renderWebScrollComponent : undefined)
    ),
    nativeGesture
  );
  // With the header in the native host, the list's detector is already
  // inside renderScrollComponent, under the page that registers it.
  const singleHeader = useSingleHeader();

  const list = (
    <AnimatedLegendList
      {...listProps}
      style={style}
      renderScrollComponent={renderScrollComponent}
      refScrollView={trackedRef}
      sharedValues={sharedValues}
    />
  );

  if (Platform.OS === 'web' || singleHeader) return list;

  return <GestureDetector gesture={nativeGesture}>{list}</GestureDetector>;
}
