/// <reference lib="dom" />

import { useEffect, useRef, type ComponentRef } from 'react';
import type { View } from 'react-native';
import { connectDragScroll } from './dragScroll.web';

/**
 * A ref for the view around a scrolling list. In the browser a mouse drag on
 * it scrolls the list and glides on release, so the preview can be used the
 * way a phone is.
 */
export function useDragScroll() {
  const ref = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    // On the web a view's ref is the element it renders.
    const root = ref.current as unknown as HTMLElement | null;
    return root ? connectDragScroll(root) : undefined;
  }, []);
  return ref;
}
