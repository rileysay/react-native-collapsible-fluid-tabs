import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import Animated from 'react-native-reanimated';

import { useTabIndex } from '../context';

type ReportSpacer = (index: number, height: number) => void;
export const InitialLayoutContext = createContext<ReportSpacer | null>(null);
export const InitialLayoutReadyContext = createContext(false);

/** True only after measured chrome and the native spacer agree. */
export function useInitialLayoutReady() {
  return useContext(InitialLayoutReadyContext);
}

/** The same native spacer view, with a layout acknowledgement shared by every adapter. */
export function HeaderSpacer({
  style,
}: {
  style: ComponentProps<typeof Animated.View>['style'];
}) {
  const report = useContext(InitialLayoutContext);
  const index = useTabIndex();
  return (
    <Animated.View
      style={style}
      onLayout={({ nativeEvent: { layout } }) => report?.(index, layout.height)}
    />
  );
}

export function useInitialLayout({
  hasHeader,
  hasPinnedHeader,
  pinnedHeaderHeight,
  topInset,
  tabBarHeight,
  initialIndex,
}: {
  hasHeader: boolean;
  hasPinnedHeader: boolean;
  pinnedHeaderHeight?: number;
  topInset: number;
  tabBarHeight: number;
  initialIndex: number;
}) {
  const done = useRef(false);
  const [ready, setReady] = useState(false);
  const [header, setHeader] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [spacers, setSpacers] = useState<Record<number, number>>({});

  const recordHeader = useCallback((height: number) => {
    if (!done.current && Number.isFinite(height) && height >= 0)
      setHeader(height);
  }, []);
  const recordPinned = useCallback((height: number) => {
    if (!done.current && Number.isFinite(height) && height >= 0)
      setPinned(height);
  }, []);
  const recordViewport = useCallback((width: number, height: number) => {
    if (
      !done.current &&
      Number.isFinite(width) &&
      width > 0 &&
      Number.isFinite(height) &&
      height > 0
    )
      setViewport({ width, height });
  }, []);
  const reportSpacer = useCallback<ReportSpacer>((index, height) => {
    if (
      !done.current &&
      Number.isInteger(index) &&
      index >= 0 &&
      Number.isFinite(height) &&
      height >= 0
    ) {
      setSpacers((current) =>
        current[index] === height ? current : { ...current, [index]: height }
      );
    }
  }, []);

  const actualHeader = hasHeader ? header : 0;
  const pinnedTotal =
    pinnedHeaderHeight != null
      ? pinnedHeaderHeight + topInset
      : hasPinnedHeader
        ? pinned === null
          ? null
          : Math.max(pinned, topInset)
        : topInset;
  const spacer = spacers[initialIndex];
  useLayoutEffect(() => {
    // A measured zero-height header is valid. Unknown height and a zero-sized
    // offscreen viewport are not. Wait for native layout of the updated spacer,
    // not a timer or the estimated height; allow half a point for pixel rounding.
    if (
      !done.current &&
      viewport.width > 0 &&
      viewport.height > 0 &&
      actualHeader !== null &&
      pinnedTotal !== null &&
      spacer !== undefined &&
      Math.abs(spacer - (actualHeader + pinnedTotal + tabBarHeight)) <= 0.5
    ) {
      done.current = true;
      setReady(true);
    }
  }, [
    viewport.width,
    viewport.height,
    actualHeader,
    pinnedTotal,
    tabBarHeight,
    spacer,
  ]);

  // Latch after first reveal. Later font, orientation and content changes use
  // normal Container measurements without blanking, resetting or remounting.
  return { ready, recordHeader, recordPinned, recordViewport, reportSpacer };
}
