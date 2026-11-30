import React, {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  type ComponentType,
  type ReactNode,
} from 'react';
import { Platform, View, type ScrollView, type ViewProps } from 'react-native';
import {
  GestureDetector,
  type NativeGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedProps,
  type SharedValue,
} from 'react-native-reanimated';

import { useTabIndex } from '../context';

export type NativeHeaderScrollHostProps = ViewProps & {
  activePageIndex: number;
  paging: boolean;
};
export type NativeHeaderScrollPageProps = ViewProps & { pageIndex: number };

/**
 * Native views that let header and tab bar drags drive the active list's own
 * UIKit scrolling. The host is the common ancestor of the header and pager;
 * each page wraps exactly one list's native scroll view.
 */
export type NativeHeaderScrollViews = {
  Host: ComponentType<NativeHeaderScrollHostProps>;
  Page: ComponentType<NativeHeaderScrollPageProps>;
};

// The host's page index and paging flag arrive through animated props, so the
// element itself is rendered without them.
type HostElementProps = Partial<NativeHeaderScrollHostProps>;

function createNativeViews({ Host, Page }: NativeHeaderScrollViews) {
  return {
    Host: Animated.createAnimatedComponent(
      Host as ComponentType<HostElementProps>
    ),
    Page,
  };
}

// The views as they were registered, and as they are rendered.
let registeredViews: NativeHeaderScrollViews | null = null;
let nativeViews: ReturnType<typeof createNativeViews> | null = null;
// How many containers are on screen, for the warning below.
let mountedHosts = 0;

/**
 * iOS only. Opts every `Tabs.Container` into native header scrolling:
 * momentum, overscroll, bounce and pull-to-refresh behave the same whether a
 * drag starts on the list, header or tab bar.
 *
 * Without registration, iOS draws the header and tab bar inside each page's
 * own scroll view, so a drag that starts on them is a touch on that page's
 * list. Registered, one header and tab bar sit above the pager instead. The
 * views must come from a native host that relocates the active list's pan
 * recognizer, and react-native-gesture-handler must support externally hosted
 * scroll pans, which no published version of it does.
 *
 * Call once at startup, before any container renders. A container reads the
 * registration as it renders and is not told when it changes, so one already
 * on screen does not follow a later call, which warns in development. Other
 * platforms ignore this call.
 *
 * @experimental Outside semantic versioning: this may change or be removed in
 * any release.
 */
export function registerNativeHeaderScroll(
  views: NativeHeaderScrollViews | null
) {
  if (Platform.OS !== 'ios') return;
  // The same views again change nothing. Made into a new host component, they
  // would mount a container's whole native tree again on its next render.
  const unchanged =
    views && registeredViews
      ? views.Host === registeredViews.Host &&
        views.Page === registeredViews.Page
      : !views && !registeredViews;
  if (unchanged) return;
  if (typeof __DEV__ !== 'undefined' && __DEV__ && mountedHosts > 0) {
    console.warn(
      '[collapsible-fluid-tabs] registerNativeHeaderScroll changed the registered views while a Tabs.Container is mounted. A container reads the registration as it renders, so one already on screen does not follow the change. Call it once at startup, before any container renders.'
    );
  }
  registeredViews = views ? { Host: views.Host, Page: views.Page } : null;
  nativeViews = views ? createNativeViews(views) : null;
}

export function isNativeHeaderScrollEnabled() {
  return nativeViews !== null;
}

const SingleHeaderContext = createContext(false);
const pageStyle = { flex: 1 } as const;

type SingleHeaderHostProps = ViewProps & {
  activeIndex: SharedValue<number>;
  paging: SharedValue<boolean>;
};
type HostRef = React.ComponentRef<typeof View>;

function NativeHost({ activeIndex, paging, ...props }: SingleHeaderHostProps) {
  const animatedProps = useAnimatedProps(() => ({
    activePageIndex: Math.round(activeIndex.value),
    paging: paging.value,
  }));
  const Host = nativeViews?.Host;
  if (!Host) return null;
  return (
    <SingleHeaderContext.Provider value>
      <Host {...props} animatedProps={animatedProps} collapsable={false} />
    </SingleHeaderContext.Provider>
  );
}

// The type is written out because this file's declarations are reachable from
// the package entry points. Inferred forwardRef output expands strict RN types
// into private, unresolvable types_generated paths.
/** The container root: a plain View unless native header scroll is registered. */
export const SingleHeaderHost: React.ForwardRefExoticComponent<
  SingleHeaderHostProps & React.RefAttributes<HostRef>
> = forwardRef<HostRef, SingleHeaderHostProps>(function SingleHeaderHostInner(
  { activeIndex, paging, ...props },
  ref
) {
  useEffect(() => {
    mountedHosts += 1;
    return () => {
      mountedHosts -= 1;
    };
  }, []);
  if (!isNativeHeaderScrollEnabled()) return <View {...props} ref={ref} />;
  // Container's imperative host ref is only used by its web scroll listener.
  // The native host's instance is deliberately not exposed as a View element.
  return <NativeHost {...props} activeIndex={activeIndex} paging={paging} />;
});
// The name React shows for it, in the component tree and in warnings.
SingleHeaderHost.displayName = 'SingleHeaderHost';

/** Registers one list's native scroll view with the host. */
export function SingleHeaderPage({ children }: { children: ReactNode }) {
  const enabled = useContext(SingleHeaderContext);
  const pageIndex = useTabIndex();
  const Page = nativeViews?.Page;
  if (!enabled || !Page) return <>{children}</>;
  return (
    <Page pageIndex={pageIndex} style={pageStyle} collapsable={false}>
      {children}
    </Page>
  );
}

// The ref still belongs to the actual ScrollView, never the registration view.
// Both library and caller-provided renderers retain their native event pipeline.
export function useSingleHeaderScrollComponent<P>(
  render: ((props: P) => React.ReactElement | null) | undefined,
  nativeGesture: NativeGesture
) {
  const enabled = isNativeHeaderScrollEnabled();
  return useMemo(() => {
    if (!enabled || !render) return render;
    type ScrollRef = React.ComponentRef<typeof ScrollView>;
    // VirtualizedList clones the returned element with its ref and item cells.
    // Keep that replaceable boundary outside the registration and detector so
    // the clone cannot replace the actual scroll view with bare list children.
    const ScrollComponent = forwardRef<ScrollRef, P>(
      function SingleHeaderScroll(props, ref) {
        const element = render({ ...props, ref } as P);
        if (!element) return null;
        const scrollView = ref
          ? React.cloneElement(
              element as React.ReactElement<{ ref?: React.Ref<ScrollRef> }>,
              { ref }
            )
          : element;
        return (
          <SingleHeaderPage>
            <GestureDetector gesture={nativeGesture}>
              {scrollView}
            </GestureDetector>
          </SingleHeaderPage>
        );
      }
    );
    return (props: P) => (
      <ScrollComponent
        {...(props as React.PropsWithoutRef<P> &
          React.RefAttributes<ScrollRef> &
          React.Attributes)}
      />
    );
  }, [enabled, render, nativeGesture]);
}
