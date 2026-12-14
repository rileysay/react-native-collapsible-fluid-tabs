import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import Animated from 'react-native-reanimated';

import { useTabIndex } from '../context';

type ReportSpacer = (index: number, height: number) => void;
/** What a list's top spacer tells its container while the container waits to show itself. */
interface InitialLayoutSpacers {
  /** The height the spacer on a page was laid out at. */
  report: ReportSpacer;
  /** A spacer is mounted on a page. Returns the call that says it is gone. */
  mount: (index: number) => () => void;
}
export const InitialLayoutContext = createContext<InitialLayoutSpacers | null>(
  null
);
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
  const spacers = useContext(InitialLayoutContext);
  const index = useTabIndex();
  // The container only waits for a page that has a spacer to wait for.
  useLayoutEffect(() => spacers?.mount(index), [spacers, index]);
  return (
    <Animated.View
      style={style}
      onLayout={({ nativeEvent: { layout } }) =>
        spacers?.report(index, layout.height)
      }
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
  const [viewportMeasured, setViewportMeasured] = useState(false);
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
      setViewportMeasured(true);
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

  // How many spacers are mounted on each page. A page whose content is not one
  // of this container's lists has none: plain content, or another container,
  // whose lists report to that container instead. Once shown, the container
  // no longer listens.
  const [mountedSpacers, setMountedSpacers] = useState<Record<number, number>>(
    {}
  );
  const mountSpacer = useCallback((index: number) => {
    const count = (by: number) => {
      if (done.current) return;
      setMountedSpacers((current) => ({
        ...current,
        [index]: (current[index] ?? 0) + by,
      }));
    };
    count(1);
    return () => count(-1);
  }, []);
  const spacerCalls = useMemo<InitialLayoutSpacers>(
    () => ({ report: reportSpacer, mount: mountSpacer }),
    [reportSpacer, mountSpacer]
  );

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
  const hasSpacer = (mountedSpacers[initialIndex] ?? 0) > 0;
  const measured =
    viewportMeasured && actualHeader !== null && pinnedTotal !== null;
  // A starting page with no spacer has nothing to wait for, and waiting would
  // leave the container hidden for good. A list may mount its spacer a commit
  // after it is first laid out, so the page gets two frames to mount one
  // before it is taken to have none.
  const [spacerlessPage, setSpacerlessPage] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (ready || !measured || hasSpacer) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setSpacerlessPage(initialIndex));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [ready, measured, hasSpacer, initialIndex]);

  // A measured zero-height header is valid. Unknown height and a zero-sized
  // offscreen viewport are not. Wait for native layout of the updated spacer,
  // not a timer or the estimated height; allow half a point for pixel rounding.
  const laidOut =
    measured &&
    (hasSpacer
      ? spacer !== undefined &&
        Math.abs(spacer - (actualHeader + pinnedTotal + tabBarHeight)) <= 0.5
      : spacerlessPage === initialIndex);
  // Latch after first reveal. Later font, orientation and content changes use
  // normal Container measurements without blanking, resetting or remounting.
  if (laidOut && !ready) setReady(true);
  useLayoutEffect(() => {
    if (ready) done.current = true;
  }, [ready]);

  return {
    ready,
    recordHeader,
    recordPinned,
    recordViewport,
    spacers: spacerCalls,
  };
}
