import React, { createContext, forwardRef, useContext, useMemo, type ReactNode } from 'react';
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { Platform, View, type ScrollView, type ViewProps } from 'react-native';
import { GestureDetector, type NativeGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';

import { useTabIndex } from '../context';

type Capability = { isSupported?: boolean; capabilityVersion?: number };
type HostViewProps = ViewProps & { activePageIndex?: number; paging?: boolean };
type PageViewProps = ViewProps & { pageIndex: number };
const capability = Platform.OS === 'ios'
  ? requireOptionalNativeModule<Capability>('BucketFluidScroll')
  : null;

// A previous development client keeps the existing per-page chrome hierarchy.
// Only the native module can opt into relocating UIKit's original recognizer.
export const SINGLE_HEADER_NATIVE_SUPPORTED =
  capability?.isSupported === true && (capability.capabilityVersion ?? 0) >= 1;

const NativeHost = SINGLE_HEADER_NATIVE_SUPPORTED
  ? Animated.createAnimatedComponent(requireNativeView<HostViewProps>('BucketFluidScroll', 'BucketFluidScrollHost'))
  : null;
const NativePage = SINGLE_HEADER_NATIVE_SUPPORTED
  ? requireNativeView<PageViewProps>('BucketFluidScroll', 'BucketFluidScrollPage')
  : null;
const SingleHeaderContext = createContext(false);

type SingleHeaderHostProps = ViewProps & {
  activeIndex: SharedValue<number>;
  paging: SharedValue<boolean>;
};
type HostRef = React.ComponentRef<typeof View>;

function CapableHost({ activeIndex, paging, ...props }: SingleHeaderHostProps) {
  const animatedProps = useAnimatedProps(() => ({
    activePageIndex: Math.round(activeIndex.value),
    paging: paging.value,
  }));
  if (!NativeHost) return null;
  return (
    <SingleHeaderContext.Provider value>
      <NativeHost {...props} animatedProps={animatedProps} collapsable={false} />
    </SingleHeaderContext.Provider>
  );
}

export const SingleHeaderHost = forwardRef<HostRef, SingleHeaderHostProps>(function SingleHeaderHost(
  { activeIndex, paging, ...props }, ref
) {
  if (!SINGLE_HEADER_NATIVE_SUPPORTED) return <View {...props} ref={ref} />;
  // Container's imperative host ref is only used by its web scroll listener.
  // Expo's native view instance is deliberately not exposed as a View element.
  return <CapableHost {...props} activeIndex={activeIndex} paging={paging} />;
});

export function SingleHeaderPage({ children }: { children: ReactNode }) {
  const enabled = useContext(SingleHeaderContext);
  const pageIndex = useTabIndex();
  if (!enabled || !NativePage) return <>{children}</>;
  return (
    <NativePage pageIndex={pageIndex} style={{ flex: 1 }} collapsable={false}>
      {children}
    </NativePage>
  );
}

// The ref still belongs to the actual ScrollView, never the registration view.
// Both library and caller-provided renderers retain their native event pipeline.
export function useSingleHeaderScrollComponent<P>(
  render: ((props: P) => React.ReactElement | null) | undefined,
  nativeGesture: NativeGesture
) {
  return useMemo(() => {
    if (!SINGLE_HEADER_NATIVE_SUPPORTED || !render) return render;
    type ScrollRef = React.ComponentRef<typeof ScrollView>;
    // VirtualizedList clones the returned element with its ref and item cells.
    // Keep that replaceable boundary outside the registration and detector so
    // the clone cannot replace the actual scroll view with bare list children.
    const ScrollComponent = forwardRef<ScrollRef, P>(function SingleHeaderScroll(props, ref) {
      const element = render({ ...props, ref } as P);
      if (!element) return null;
      const scrollView = ref
        ? React.cloneElement(element as React.ReactElement<{ ref?: React.Ref<ScrollRef> }>, { ref })
        : element;
      return (
        <SingleHeaderPage>
          <GestureDetector gesture={nativeGesture}>{scrollView}</GestureDetector>
        </SingleHeaderPage>
      );
    });
    return (props: P) => (
      <ScrollComponent {...(props as React.PropsWithoutRef<P> & React.RefAttributes<ScrollRef> & React.Attributes)} />
    );
  }, [render, nativeGesture]);
}
