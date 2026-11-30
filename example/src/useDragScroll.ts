import { useRef, type ComponentRef } from 'react';
import type { View } from 'react-native';

/**
 * A ref for the view around a scrolling list. On a phone it does nothing: a
 * finger already scrolls the list. The web counterpart lets a mouse drag
 * scroll it too.
 */
export function useDragScroll() {
  return useRef<ComponentRef<typeof View>>(null);
}
