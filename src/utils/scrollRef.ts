import { Platform } from 'react-native';
import {
  scrollTo,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';

const IS_IOS = Platform.OS === 'ios';

export function scrollToMountedRef(
  ref: AnimatedRef<any> | undefined,
  mounted: SharedValue<boolean> | undefined,
  x: number,
  y: number,
  animated: boolean
) {
  'worklet';
  // Reanimated 4.7 maps animated refs to non-callable shareables on the UI runtime.
  if (!ref || !mounted?.value) return false;
  scrollTo(ref, x, y, animated);
  return true;
}

/** Interrupt native momentum at a vertical offset, including an unchanged one. */
export function stopScrollAtOffset(
  ref: AnimatedRef<any> | undefined,
  mounted: SharedValue<boolean> | undefined,
  y: number
) {
  'worklet';
  if (!ref || !mounted?.value) return false;
  if (IS_IOS) {
    // RN iOS skips setContentOffset when the offset is unchanged, so a single
    // scrollTo can leave deceleration running. Change it by one point and
    // restore it synchronously before the next frame. Move toward zero when
    // below the top so the intermediate offset also works at the bottom edge.
    scrollTo(ref, 0, y > 0 ? Math.max(0, y - 1) : y + 1, false);
  }
  scrollTo(ref, 0, y, false);
  return true;
}

/** AnimatedRef retains its last native tag after null; track attachment separately. */
export function setScrollRef<T>(
  ref: (instance: T | null) => unknown,
  mounted: SharedValue<boolean>,
  instance: T | null
): void {
  if (instance === null) {
    mounted.value = false;
    ref(null);
    return;
  }

  ref(instance);
  mounted.value = true;
}
