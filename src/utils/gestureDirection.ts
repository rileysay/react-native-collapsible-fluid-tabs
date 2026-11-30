export type PanDirection = 'undecided' | 'horizontal' | 'vertical';

export type DirectionConfig = {
  horizontalDistance: number;
  verticalDistance: number;
  ratio: number;
};

export const DEFAULT_SWIPE_ACTIVATION = 15;
export const DEFAULT_SWIPE_FAIL = 10;
export const DEFAULT_SWIPE_DIRECTION_RATIO = 1.4;
/**
 * How far up or down a touch that landed on a gliding list moves before the
 * pager leaves it to the list.
 */
export const GLIDE_SCROLL_DISTANCE = 4;

/**
 * Whether a pager leaves a touch that landed on a list still gliding to that
 * list, given how far the touch has moved. Such a touch is nearly always more
 * scrolling, and iOS's own scroll views follow it from the first point. So it
 * is the list's as soon as it has moved GLIDE_SCROLL_DISTANCE up or down and
 * no further sideways than that, and also once it has gone far enough sideways
 * to be judged (horizontalDistance) without being clearly sideways (ratio).
 * Only a touch that is clearly sideways by then is still the pager's, under
 * the usual rule; this never says yes to one of those.
 */
export function glideYieldsToScroll(
  translationX: number,
  translationY: number,
  {
    horizontalDistance,
    ratio,
  }: Pick<DirectionConfig, 'horizontalDistance' | 'ratio'>
): boolean {
  'worklet';
  const x = Math.abs(translationX);
  const y = Math.abs(translationY);
  if (y >= GLIDE_SCROLL_DISTANCE && y >= x) return true;
  return x >= horizontalDistance && x < y * ratio;
}

/** Shared direction boundary for paging, chrome drags, and content gestures. */
export function resolvePanDirection(
  translationX: number,
  translationY: number,
  { horizontalDistance, verticalDistance, ratio }: DirectionConfig
): PanDirection {
  'worklet';
  const x = Math.abs(translationX);
  const y = Math.abs(translationY);
  if (x === 0 && y === 0) return 'undecided';

  if (x >= horizontalDistance && x > y && x >= y * ratio) {
    return 'horizontal';
  }
  if (y >= verticalDistance && y >= x * ratio) {
    return 'vertical';
  }

  // An ambiguous diagonal counts as scrolling once it reaches a third more
  // than the larger activation distance, 20 points by default. At twice that,
  // 30 points, a thumb's arc up or down the screen spent most of its start
  // held still, as a list waits for the pager to give the touch up. This only
  // ever decides for scrolling, so no more touches become swipes.
  if (
    Math.max(x, y) >=
    (Math.max(horizontalDistance, verticalDistance) * 4) / 3
  ) {
    return 'vertical';
  }
  return 'undecided';
}
