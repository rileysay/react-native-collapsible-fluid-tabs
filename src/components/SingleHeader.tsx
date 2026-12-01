import React, {
  createContext,
  forwardRef,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';
import { Platform, View, type ScrollView, type ViewProps } from 'react-native';
import {
  GestureDetector,
  type NativeGesture,
} from 'react-native-gesture-handler';
import { useAnimatedProps, type SharedValue } from 'react-native-reanimated';

import { useTabIndex, useTabsContext } from '../context';
import {
  available,
  Host,
  Page,
  type HeaderHostState,
} from './nativeHeaderViews';

/**
 * Whether a container that asks for `nativeHeaderScroll` gets it: only on
 * iOS, and only in an app built with the library's native views.
 */
export function canUseNativeHeaderScroll() {
  return Platform.OS === 'ios' && available;
}

let warnedMissingViews = false;

/**
 * Says once, in development, that `nativeHeaderScroll` was set to true on iOS
 * in an app built without the native views. The container then draws the
 * header inside each list, as with the prop set to false, which would
 * otherwise give no hint why. The container calls this only when the app set
 * the prop itself, not for the default.
 */
export function warnIfNativeHeaderViewsMissing() {
  if (warnedMissingViews || Platform.OS !== 'ios' || available) return;
  if (typeof __DEV__ === 'undefined' || !__DEV__) return;
  warnedMissingViews = true;
  console.warn(
    "[collapsible-fluid-tabs] nativeHeaderScroll is set, but this app was built without the library's iOS native views, so the header is drawn inside each list instead. Rebuild the app with version 2.0.0 or later of the library and install pods. Expo Go does not have the views."
  );
}

// Whether the nearest container draws one header above its pages. Each
// container says so for its own pages, so a container in a page of another
// never registers its lists with the outer one's host.
const SingleHeaderContext = createContext(false);
const fillStyle = { flex: 1 } as const;

/** Whether this list's container draws one header above its pages. */
export function useSingleHeader() {
  return useContext(SingleHeaderContext);
}

type SingleHeaderHostProps = ViewProps & {
  /** Draw the header once, in the native host. Only true where it can be. */
  enabled: boolean;
  activeIndex: SharedValue<number>;
  paging: SharedValue<boolean>;
  /** Drawn after the children, over them, and never inside the native host. */
  outsideHost?: ReactNode;
};
type HostRef = React.ComponentRef<typeof View>;

function NativeHost({
  activeIndex,
  paging,
  ...props
}: Omit<SingleHeaderHostProps, 'enabled' | 'outsideHost'>) {
  const { hostNativeGesture } = useTabsContext();
  const animatedProps = useAnimatedProps<HeaderHostState>(() => ({
    activePageIndex: Math.round(activeIndex.value),
    paging: paging.value,
  }));
  if (!Host) return null;
  // The host takes the active list's pan onto itself, and Gesture Handler
  // then gives that pan the relations of the Native gesture on the host:
  // the pager first, and presses cancelled once it scrolls. The detector
  // binds the gesture to its only child, so the host must be that child.
  return (
    <SingleHeaderContext.Provider value>
      <GestureDetector gesture={hostNativeGesture}>
        <Host {...props} animatedProps={animatedProps} collapsable={false} />
      </GestureDetector>
    </SingleHeaderContext.Provider>
  );
}

// The type is written out because this file's declarations are reachable from
// the package entry points. Inferred forwardRef output expands strict RN types
// into private, unresolvable types_generated paths.
/**
 * The container root: a plain View. When enabled, it holds the native host,
 * which holds the children, and then `outsideHost`.
 */
export const SingleHeaderHost: React.ForwardRefExoticComponent<
  SingleHeaderHostProps & React.RefAttributes<HostRef>
> = forwardRef<HostRef, SingleHeaderHostProps>(function SingleHeaderHostInner(
  { enabled, activeIndex, paging, outsideHost, children, ...props },
  ref
) {
  if (!enabled || !Host) {
    return (
      <SingleHeaderContext.Provider value={false}>
        <View {...props} ref={ref}>
          {children}
          {outsideHost}
        </View>
      </SingleHeaderContext.Provider>
    );
  }
  // The host holds the active list's pan, so a drag that starts anywhere in
  // it scrolls that list. A view that must not, such as a tab bar at the
  // bottom, is drawn beside the host instead. The root, not the host, takes
  // the container's style, so that view sits where it would without a host.
  return (
    <SingleHeaderContext.Provider value={false}>
      <View {...props} ref={ref}>
        <NativeHost activeIndex={activeIndex} paging={paging} style={fillStyle}>
          {children}
        </NativeHost>
        {outsideHost}
      </View>
    </SingleHeaderContext.Provider>
  );
});
// The name React shows for it, in the component tree and in warnings.
SingleHeaderHost.displayName = 'SingleHeaderHost';

/** Registers one list's native scroll view with the host. */
export function SingleHeaderPage({ children }: { children: ReactNode }) {
  const enabled = useSingleHeader();
  const pageIndex = useTabIndex();
  if (!enabled || !Page) return <>{children}</>;
  return (
    <Page pageIndex={pageIndex} style={fillStyle} collapsable={false}>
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
  const enabled = useSingleHeader();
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
