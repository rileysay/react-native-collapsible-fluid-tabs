// Pure, worklet-safe math for the pager and collapsing header. Kept free of
// Reanimated / RN imports so it runs identically on the UI thread (workletized
// by the Babel plugin) and in plain Jest. The `'worklet'` directives are no-ops
// outside the Reanimated runtime.

/** How far ahead of the release point a flick is projected, in seconds. */
const PROJECTION = 0.12;
/** Velocity (points/s) above which a flick flips the page regardless of distance. */
const FLICK_VELOCITY = 800;

/** Normalize public indices before indexing arrays or positioning the pager. */
export function clampTabIndex(index: number, tabCount: number): number {
  'worklet';
  const finiteIndex = Number.isFinite(index) ? index : 0;
  return Math.max(0, Math.min(Math.round(finiteIndex), tabCount - 1));
}

/**
 * Decide which page to land on after a horizontal pan release. A page flips
 * when the projected landing point passes a quarter page, or when the release
 * velocity alone exceeds the flick threshold.
 */
export function resolveSnapIndex(
  currentIndex: number,
  translationX: number,
  velocityX: number,
  pageWidth: number,
  tabCount: number,
  canceled: boolean = false
): number {
  'worklet';
  const index = clampTabIndex(currentIndex, tabCount);
  if (
    canceled ||
    tabCount <= 1 ||
    !Number.isFinite(pageWidth) ||
    pageWidth <= 0
  ) {
    return index;
  }

  // A fast reversal follows the release velocity in either direction. Checking
  // projected distance first made identical mirrored flicks behave differently.
  if (Math.abs(velocityX) > FLICK_VELOCITY) {
    return clampTabIndex(index + (velocityX < 0 ? 1 : -1), tabCount);
  }
  const projected = translationX + velocityX * PROJECTION;
  if (projected < -pageWidth / 4) {
    return Math.min(index + 1, tabCount - 1);
  }
  if (projected > pageWidth / 4) {
    return Math.max(index - 1, 0);
  }
  return index;
}

/**
 * How far a page counts as having been moved when it is let go, for
 * resolveSnapIndex, measured from the page the pager was on or heading to.
 *
 * For a page that was at rest when the swipe took hold, that is the finger's
 * travel since it came down, which is further than the page is drawn by the
 * 15 or so points it moved before the swipe took hold: the swipe is given
 * that much. Only while the finger is further than the page the same way,
 * though. One that took hold going one way and was then dragged back the
 * other is judged by where the page is drawn, or that start would hold it
 * back by as much, and a page plainly past a quarter would spring back.
 *
 * One caught while still moving was already some way over, which the
 * finger's travel since leaves out, so a second swipe made while the page was
 * springing back from the first needed a whole quarter page more and sprang
 * back again while plainly past a quarter. It is judged by where it is drawn
 * instead, but only when the finger moved it further that way. A page caught
 * on its way to the next one is still drawn most of a page short of it, and a
 * small push onward must not read as having dragged it that far back: it then
 * stays with the page it was heading to.
 */
export function releaseTravel(
  caught: boolean,
  fingerTravel: number,
  drawnTravel: number
): number {
  'worklet';
  if (!caught) {
    return fingerTravel * drawnTravel > 0 &&
      Math.abs(fingerTravel) > Math.abs(drawnTravel)
      ? fingerTravel
      : drawnTravel;
  }
  return drawnTravel * fingerTravel > 0 ? drawnTravel : 0;
}

type TouchPoint = { absoluteX: number };

/**
 * How far a pan's position moves when fingers land or lift. A pan gives where
 * the middle of the fingers that are down is, so it jumps then, by more than
 * any finger moved. `all` is every finger in a touch event and `changed` the
 * ones landing or lifting, which `all` lists too either way, as Gesture
 * Handler's touch events do. 0 when no finger is left on one side of the
 * change.
 */
export function touchCentreShift(
  all: readonly TouchPoint[],
  changed: readonly TouchPoint[],
  landing: boolean
): number {
  'worklet';
  let sumAll = 0;
  let sumChanged = 0;
  for (let i = 0; i < all.length; i++) sumAll += all[i]!.absoluteX;
  for (let i = 0; i < changed.length; i++) sumChanged += changed[i]!.absoluteX;
  const others = all.length - changed.length;
  if (others <= 0 || all.length <= 0) return 0;
  const shift = sumAll / all.length - (sumAll - sumChanged) / others;
  return landing ? shift : -shift;
}

/**
 * Whether a pager on page `index` of `tabCount`, or on its way there, has a
 * page for a sideways swipe to go to. `translationX` is the swipe's travel:
 * above 0 it heads for the page before, otherwise for the page after.
 */
export function hasPageToward(
  index: number,
  tabCount: number,
  translationX: number
): boolean {
  'worklet';
  const current = clampTabIndex(index, tabCount);
  return translationX > 0 ? current > 0 : current < tabCount - 1;
}

/**
 * How much of the finger's movement a page follows once it is past the first
 * or last page.
 */
export const RUBBER_BAND_RESISTANCE = 0.3;

/**
 * Apply rubber-band resistance once a value moves past its bounds, so dragging
 * beyond the first / last page feels springy rather than hard-stopped.
 */
export function rubberBand(
  raw: number,
  minX: number,
  maxX: number,
  resistance?: number
): number {
  'worklet';
  // The fallback is read here, not as a default parameter: a worklet carries
  // over the outside values its body uses, and on the UI thread a constant
  // named only in a default parameter does not exist.
  const r = resistance ?? RUBBER_BAND_RESISTANCE;
  if (raw > maxX) return maxX + (raw - maxX) * r;
  if (raw < minX) return minX + (raw - minX) * r;
  return raw;
}

/**
 * The value rubberBand was given to come out as `banded`: where a page drawn
 * past its bounds would be had it followed the finger all the way. A value
 * within the bounds is returned as it is.
 */
export function undoRubberBand(
  banded: number,
  minX: number,
  maxX: number,
  resistance?: number
): number {
  'worklet';
  // Read here, not as a default parameter: see rubberBand.
  const r = resistance ?? RUBBER_BAND_RESISTANCE;
  if (banded > maxX) return maxX + (banded - maxX) / r;
  if (banded < minX) return minX + (banded - minX) / r;
  return banded;
}

/** Scroll distance over which the collapsible header may collapse. */
export function getHeaderCollapseRange(
  headerHeight: number,
  minHeaderHeight: number = 0
): number {
  'worklet';
  const h = Math.max(0, headerHeight);
  const min = Math.min(Math.max(0, minHeaderHeight), h);
  return h - min;
}

/**
 * Vertical offset for the collapsing header given the active list's scroll
 * position. With `stretch`, overscroll (negative scrollY) pushes the header
 * down; otherwise overscroll is ignored and the header only collapses upward.
 */
export function collapseTranslateY(
  scrollY: number,
  headerHeight: number,
  stretch: boolean,
  minHeaderHeight: number = 0
): number {
  'worklet';
  if (scrollY < 0) return stretch ? -scrollY : 0;
  const range = getHeaderCollapseRange(headerHeight, minHeaderHeight);
  return -Math.min(scrollY, range);
}

type ScrollOffsetFallback = number | { value: number };

function readFallbackScrollOffset(fallbackScrollY: ScrollOffsetFallback) {
  'worklet';
  return typeof fallbackScrollY === 'number'
    ? fallbackScrollY
    : fallbackScrollY.value;
}

/** Header-visible scroll offset. During a programmatic scroll-to-top animation
 *  the native list may emit scroll events unevenly, so header chrome reads the
 *  UI-thread-driven programmatic offset until the list lands at 0.
 *
 *  On Android `stretch`, pull-to-refresh is driven synthetically via the
 *  mirrored `scrollY` while the native list stays at offset 0 — prefer that
 *  negative fallback over the per-page value so the chrome rides the pull. */
export function getHeaderScrollOffset(
  activeIndex: number,
  tabCount: number,
  perPageScrollY: readonly { value: number }[],
  fallbackScrollY: ScrollOffsetFallback,
  scrollToTopIndex: number,
  scrollToTopOffset: number
): number {
  'worklet';
  if (tabCount <= 0) return readFallbackScrollOffset(fallbackScrollY);
  const i = clampTabIndex(activeIndex, tabCount);
  if (scrollToTopIndex === i) return scrollToTopOffset;
  const fallback = readFallbackScrollOffset(fallbackScrollY);
  const pageY = perPageScrollY[i];
  const pageOffset = pageY ? pageY.value : fallback;
  // `<= 1` matches the custom pull's own at-top checks (enable + preserve
  // guards): lists can rest at fractional offsets, which must not mask the
  // negative pull.
  if (fallback < 0 && pageOffset <= 1) return fallback;
  return pageOffset;
}
