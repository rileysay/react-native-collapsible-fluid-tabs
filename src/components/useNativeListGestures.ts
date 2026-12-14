import { useMemo } from 'react';
import {
  useNativeGesture,
  type usePanGesture,
} from 'react-native-gesture-handler';

import type { PagerPan } from '../types';
import type { HeaderScroll } from './useHeaderScroll';

type PanGesture = ReturnType<typeof usePanGesture>;

/**
 * The Native gestures that bring each list's scroll view, and the native
 * header host, into Gesture Handler arbitration behind the pager's pan.
 */
export function useNativeListGestures({
  tabCount,
  nativeHeaderScroll,
  pagerPanHandlerTag,
  ancestorPans,
  headerScroll,
}: {
  tabCount: number;
  nativeHeaderScroll: boolean;
  pagerPanHandlerTag: number;
  ancestorPans: PagerPan[];
  headerScroll: HeaderScroll;
}) {
  const panGestureWaitRef = useMemo(
    () => ({ handlerTag: pagerPanHandlerTag }),
    [pagerPanHandlerTag]
  );
  const nativeListConfig = useMemo(
    () => ({
      // In a pager inside a page of another pager, a list waits for every
      // one of those pagers to turn the touch down, as an outer pager's own
      // lists wait for it. Otherwise a list still gliding takes the touch at
      // once, and the outer pager never gets it.
      requireToFail:
        ancestorPans.length > 0
          ? ([
              panGestureWaitRef,
              ...ancestorPans.map(({ handlerTag }) => ({ handlerTag })),
            ] as unknown as PanGesture)
          : (panGestureWaitRef as unknown as PanGesture),
      onTouchesDown: () => {
        'worklet';
        headerScroll.cancel();
      },
    }),
    // By the outer pagers' handler tags, which stay the same, not by their
    // gesture objects, which are new whenever their contexts are rebuilt.
    [panGestureWaitRef, ancestorPans, headerScroll]
  );

  // A host Native gesture brings each scroll view into RNGH arbitration.
  // requireToFail gives the pager first chance to recognize horizontal intent;
  // a vertical failure releases the list. disallowInterruption would also
  // cancel competing taps/pulls, so it is deliberately left off.
  // Android's gesture-aware RefreshControl blocks this list gesture through
  // useAutoRefreshControl. Host attachment is the tested adapter arrangement,
  // not a claim that virtual Native gestures never work in RNGH 3.
  // One per page, made here rather than by each page's list: the pull pan
  // names them all as gestures it recognizes alongside, which needs their
  // handler tags before any list mounts. tabCount is stable for this
  // component's lifetime because Container remounts it when the tabs change.
  const nativeListGestures: ReturnType<typeof useNativeGesture>[] = [];
  for (let i = 0; i < tabCount; i++) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    nativeListGestures.push(useNativeGesture(nativeListConfig));
  }
  // Native handler tags and their wait relation stay fixed until remount.
  const listNativeGestures = useMemo(
    () => nativeListGestures,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tabCount]
  );
  // With nativeHeaderScroll, the native host takes the active list's pan onto
  // itself, and Gesture Handler then looks that pan up by the Native gesture
  // on the host, not the list's. So the host's gesture is set up as the
  // lists' are, and kept the same way.
  const nativeHostGesture = useNativeGesture(nativeListConfig);
  const hostNativeGesture = useMemo(
    () => nativeHostGesture,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  // The pull goes alongside a list's pan, wherever that pan is looked up.
  const pullAlongside = useMemo(
    () =>
      nativeHeaderScroll
        ? [...listNativeGestures, hostNativeGesture]
        : listNativeGestures,
    [nativeHeaderScroll, listNativeGestures, hostNativeGesture]
  );

  return { listNativeGestures, hostNativeGesture, pullAlongside };
}
