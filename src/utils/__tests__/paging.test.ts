import {
  RUBBER_BAND_RESISTANCE,
  clampTabIndex,
  collapseTranslateY,
  getHeaderCollapseRange,
  getHeaderScrollOffset,
  hasPageToward,
  releaseTravel,
  resolveSnapIndex,
  rubberBand,
  touchCentreShift,
  undoRubberBand,
} from '../paging';

const PAGE = 300;

describe('clampTabIndex', () => {
  it('normalizes initial, controlled and imperative indices consistently', () => {
    expect(clampTabIndex(-2, 3)).toBe(0);
    expect(clampTabIndex(10, 3)).toBe(2);
    expect(clampTabIndex(1.6, 3)).toBe(2);
    expect(clampTabIndex(0.4, 3)).toBe(0);
  });

  it('keeps invalid numeric input out of layout transforms and array lookups', () => {
    expect(clampTabIndex(NaN, 3)).toBe(0);
    expect(clampTabIndex(Infinity, 3)).toBe(0);
    expect(clampTabIndex(-Infinity, 3)).toBe(0);
  });
});

describe('resolveSnapIndex', () => {
  it('stays on the current page for a small, slow drag', () => {
    expect(resolveSnapIndex(1, -20, 0, PAGE, 3)).toBe(1);
    expect(resolveSnapIndex(1, 20, 0, PAGE, 3)).toBe(1);
  });

  it('advances when dragged past a quarter page', () => {
    expect(resolveSnapIndex(0, -(PAGE / 4) - 1, 0, PAGE, 3)).toBe(1);
  });

  it('goes back when dragged past a quarter page the other way', () => {
    expect(resolveSnapIndex(2, PAGE / 4 + 1, 0, PAGE, 3)).toBe(1);
  });

  it('flips on a fast flick even with little translation', () => {
    expect(resolveSnapIndex(0, -5, -1200, PAGE, 3)).toBe(1);
    expect(resolveSnapIndex(2, 5, 1200, PAGE, 3)).toBe(1);
  });

  it('uses velocity projection so a short fast flick still flips', () => {
    // translation alone (-10) is under a quarter page (-75), and projected
    // with velocity (-10 + -400*0.12 = -58) is still under, so no flip...
    expect(resolveSnapIndex(0, -10, -400, PAGE, 3)).toBe(0);
    // ...a larger drag with the same velocity projects past the threshold
    // (-40 + -400*0.12 = -88 < -75).
    expect(resolveSnapIndex(0, -40, -400, PAGE, 3)).toBe(1);
  });

  it('clamps at the first and last page', () => {
    expect(resolveSnapIndex(0, 200, 2000, PAGE, 3)).toBe(0);
    expect(resolveSnapIndex(2, -200, -2000, PAGE, 3)).toBe(2);
  });

  it('follows a fast reversal symmetrically in both directions', () => {
    expect(resolveSnapIndex(1, -240, 1000, PAGE, 3)).toBe(0);
    expect(resolveSnapIndex(1, 240, -1000, PAGE, 3)).toBe(2);
  });

  it('returns to the current tab when a recognized swipe is canceled', () => {
    expect(resolveSnapIndex(1, -240, -1200, PAGE, 3, true)).toBe(1);
    expect(resolveSnapIndex(1, 240, 1200, PAGE, 3, true)).toBe(1);
  });

  it('does not navigate before a valid page width is available', () => {
    expect(resolveSnapIndex(1, -100, -1200, 0, 3)).toBe(1);
    expect(resolveSnapIndex(1, -100, -1200, NaN, 3)).toBe(1);
  });

  it('normalizes the current index and keeps a single page at index zero', () => {
    expect(resolveSnapIndex(99, 0, 0, PAGE, 3)).toBe(2);
    expect(resolveSnapIndex(0, -240, -1200, PAGE, 1)).toBe(0);
  });
});

describe('releaseTravel', () => {
  // A phone 393 points wide, so a quarter page is just over 98 points.
  const WIDTH = 393;
  const PAGES = 3;
  /** Which page a slow release lands on, from `page`, having counted `travel`. */
  const lands = (page: number, travel: number) =>
    resolveSnapIndex(page, travel, 0, WIDTH, PAGES);

  it('judges a page that was at rest by the finger while it is further the same way', () => {
    // The finger is ahead of the page by what it moved before the swipe took
    // hold.
    expect(releaseTravel(false, -120, -100)).toBe(-120);
    expect(releaseTravel(false, 40, 25)).toBe(40);
    // The finger's start can carry a release past a quarter page.
    expect(lands(1, releaseTravel(false, -105, -90))).toBe(2);
    expect(lands(1, -90)).toBe(1);
  });

  it('judges a swipe from rest dragged back the other way by where the page is drawn', () => {
    // Took hold going right at 16 points, then dragged 111 left of where it
    // took hold: the finger is 95 left of where it came down, the page 111.
    expect(releaseTravel(false, -95, -111)).toBe(-111);
    expect(lands(1, releaseTravel(false, -95, -111))).toBe(2);
    // Back past where it started: the page is drawn the other way.
    expect(releaseTravel(false, 5, -10)).toBe(-10);
  });

  it('gives a touch that moved neither the finger nor the page no travel', () => {
    expect(releaseTravel(false, 0, 0)).toBe(0);
    expect(releaseTravel(true, 0, 0)).toBe(0);
  });

  it('counts how far over a page springing back already was for a second swipe', () => {
    // Caught 30 points towards the next page, then pushed 70 more: drawn 100
    // over.
    const travel = releaseTravel(true, -70, -100);
    expect(travel).toBe(-100);
    expect(lands(0, travel)).toBe(1);
    // By the finger alone it would have sprung back again.
    expect(lands(0, -70)).toBe(0);
  });

  it('does not send a page caught on its way to the next one back for a push onward', () => {
    // Heading to page 1, still 200 points short of it, pushed 50 further on.
    expect(releaseTravel(true, -50, 150)).toBe(0);
    expect(lands(1, releaseTravel(true, -50, 150))).toBe(1);
    // Caught and let go without moving it.
    expect(lands(1, releaseTravel(true, 0, 200))).toBe(1);
  });

  it('sends a page caught on its way and dragged back, back', () => {
    expect(lands(1, releaseTravel(true, 30, 230))).toBe(0);
  });

  it('sends a page caught on its way and pushed on past the page it was heading to, on', () => {
    // 200 short, pushed 350: drawn 150 past page 1.
    expect(lands(1, releaseTravel(true, -350, -150))).toBe(2);
    // 200 short, pushed 250: drawn only 50 past page 1, so it stays there.
    expect(lands(1, releaseTravel(true, -250, -50))).toBe(1);
  });

  it('still lets a flick go one page on from where the pager was heading', () => {
    expect(
      resolveSnapIndex(1, releaseTravel(true, -20, 180), -1200, WIDTH, PAGES)
    ).toBe(2);
    expect(
      resolveSnapIndex(1, releaseTravel(true, 20, 220), 1200, WIDTH, PAGES)
    ).toBe(0);
  });
});

describe('touchCentreShift', () => {
  /** Touches as Gesture Handler's touch events give them: an id and a screen position. */
  const touches = (...xs: number[]) =>
    xs.map((absoluteX, id) => ({ id, absoluteX }));

  it('moves the middle of the fingers by half the gap when a second one lands', () => {
    // One finger at 100, a second lands at 300: the middle goes from 100 to 200.
    const all = touches(100, 300);
    expect(touchCentreShift(all, [all[1]!], true)).toBe(100);
  });

  it('moves the middle of the fingers back when one lifts', () => {
    // Fingers at 100 and 200, the one at 100 lifts: the middle goes from 150
    // to 200.
    const all = touches(100, 200);
    expect(touchCentreShift(all, [all[0]!], false)).toBe(50);
    // A lift and then a landing, with no move between, each counted on its
    // own: the one at 200 stays, one lands at 300, the middle goes from 200 to
    // 250.
    const after = touches(200, 300);
    expect(touchCentreShift(after, [after[1]!], true)).toBe(50);
  });

  it('counts every finger that lands or lifts in the same event', () => {
    // One finger at 90, two more land at 150 and 240: the middle goes from 90
    // to 160.
    const all = touches(90, 150, 240);
    expect(touchCentreShift(all, [all[1]!, all[2]!], true)).toBe(70);
    // And back when those two lift together.
    expect(touchCentreShift(all, [all[1]!, all[2]!], false)).toBe(-70);
  });

  it('moves nothing for the first finger down or the last one up', () => {
    const one = touches(120);
    expect(touchCentreShift(one, one, true)).toBe(0);
    expect(touchCentreShift(one, one, false)).toBe(0);
    // Nor for fingers that all land at once, or an event with none.
    const two = touches(120, 260);
    expect(touchCentreShift(two, two, true)).toBe(0);
    expect(touchCentreShift([], [], true)).toBe(0);
  });
});

describe('rubberBand', () => {
  it('passes values through when inside bounds', () => {
    expect(rubberBand(-150, -600, 0)).toBe(-150);
    expect(rubberBand(0, -600, 0)).toBe(0);
    expect(rubberBand(-600, -600, 0)).toBe(-600);
  });

  it('applies resistance past the max bound', () => {
    expect(rubberBand(100, -600, 0)).toBeCloseTo(30);
  });

  it('applies resistance past the min bound', () => {
    expect(rubberBand(-700, -600, 0)).toBeCloseTo(-630);
  });

  it('honors a custom resistance factor', () => {
    expect(rubberBand(100, -600, 0, 0.5)).toBeCloseTo(50);
  });

  it('follows three tenths of the way past a bound unless told otherwise', () => {
    expect(RUBBER_BAND_RESISTANCE).toBe(0.3);
    expect(rubberBand(200, -600, 0)).toBeCloseTo(200 * RUBBER_BAND_RESISTANCE);
  });
});

describe('undoRubberBand', () => {
  it('passes values through when inside bounds', () => {
    expect(undoRubberBand(-150, -600, 0)).toBe(-150);
    expect(undoRubberBand(0, -600, 0)).toBe(0);
    expect(undoRubberBand(-600, -600, 0)).toBe(-600);
  });

  it('gives where a page drawn past the max bound would be without resistance', () => {
    expect(undoRubberBand(30, -600, 0)).toBeCloseTo(100);
  });

  it('gives where a page drawn past the min bound would be without resistance', () => {
    expect(undoRubberBand(-630, -600, 0)).toBeCloseTo(-700);
  });

  it('honors a custom resistance factor', () => {
    expect(undoRubberBand(50, -600, 0, 0.5)).toBeCloseTo(100);
    expect(undoRubberBand(-650, -600, 0, 0.5)).toBeCloseTo(-700);
  });

  it.each([-900, -700, -600.5, -600, -300, 0, 0.5, 45, 400])(
    'gives back what rubberBand was given, for %s',
    (raw) => {
      expect(undoRubberBand(rubberBand(raw, -600, 0), -600, 0)).toBeCloseTo(
        raw
      );
      expect(
        undoRubberBand(rubberBand(raw, -600, 0, 0.5), -600, 0, 0.5)
      ).toBeCloseTo(raw);
    }
  );
});

describe('hasPageToward', () => {
  it('has a page before every page but the first, for a swipe back', () => {
    expect(hasPageToward(0, 3, 16)).toBe(false);
    expect(hasPageToward(1, 3, 16)).toBe(true);
    expect(hasPageToward(2, 3, 1)).toBe(true);
  });

  it('has a page after every page but the last, for a swipe on', () => {
    expect(hasPageToward(0, 3, -16)).toBe(true);
    expect(hasPageToward(1, 3, -1)).toBe(true);
    expect(hasPageToward(2, 3, -16)).toBe(false);
  });

  it('takes a touch that has not moved sideways as a swipe on', () => {
    expect(hasPageToward(0, 3, 0)).toBe(true);
    expect(hasPageToward(2, 3, 0)).toBe(false);
  });

  it('has no page either way in a pager of one page, or of none', () => {
    for (const tabCount of [0, 1]) {
      expect(hasPageToward(0, tabCount, 16)).toBe(false);
      expect(hasPageToward(0, tabCount, -16)).toBe(false);
    }
  });

  it('goes by the nearest page for an index that is not one', () => {
    expect(hasPageToward(-1, 3, 16)).toBe(false);
    expect(hasPageToward(7, 3, -16)).toBe(false);
    expect(hasPageToward(NaN, 3, 16)).toBe(false);
  });
});

describe('collapseTranslateY', () => {
  it('collapses upward as the list scrolls down, clamped to header height', () => {
    expect(collapseTranslateY(0, 200, false)).toBe(-0);
    expect(collapseTranslateY(120, 200, false)).toBe(-120);
    expect(collapseTranslateY(500, 200, false)).toBe(-200);
  });

  it('ignores overscroll when not stretching', () => {
    expect(collapseTranslateY(-80, 200, false)).toBe(0);
  });

  it('pushes the header down on overscroll when stretching', () => {
    expect(collapseTranslateY(-80, 200, true)).toBe(80);
  });

  it('stops collapsing once the minimum visible header height remains', () => {
    expect(getHeaderCollapseRange(200, 60)).toBe(140);
    expect(collapseTranslateY(100, 200, false, 60)).toBe(-100);
    expect(collapseTranslateY(500, 200, false, 60)).toBe(-140);
    expect(collapseTranslateY(-80, 200, true, 60)).toBe(80);
  });
});

describe('getHeaderScrollOffset', () => {
  const pages = (...values: number[]) => values.map((value) => ({ value }));

  it('returns the active page offset in normal scrolling', () => {
    expect(
      getHeaderScrollOffset(1, 3, pages(10, 120, 0), { value: 120 }, -1, 0)
    ).toBe(120);
  });

  it('returns the programmatic offset during scroll-to-top on the active tab', () => {
    expect(
      getHeaderScrollOffset(1, 3, pages(10, 120, 0), { value: 120 }, 1, 42)
    ).toBe(42);
  });

  it('ignores scroll-to-top running on another tab', () => {
    expect(
      getHeaderScrollOffset(0, 3, pages(10, 120, 0), { value: 10 }, 1, 42)
    ).toBe(10);
  });

  it('prefers a negative fallback while the page rests at the top (custom pull)', () => {
    expect(
      getHeaderScrollOffset(0, 3, pages(0, 0, 0), { value: -56 }, -1, 0)
    ).toBe(-56);
  });

  it('prefers a negative fallback when the page rests at a fractional offset', () => {
    expect(
      getHeaderScrollOffset(0, 3, pages(0.4, 0, 0), { value: -56 }, -1, 0)
    ).toBe(-56);
  });

  it('does not let a negative fallback mask a genuinely scrolled page', () => {
    expect(
      getHeaderScrollOffset(0, 3, pages(80, 0, 0), { value: -56 }, -1, 0)
    ).toBe(80);
  });

  it('clamps the active index into range', () => {
    expect(
      getHeaderScrollOffset(5, 3, pages(0, 0, 90), { value: 90 }, -1, 0)
    ).toBe(90);
  });

  it('uses a real page for fractional or invalid indices', () => {
    expect(
      getHeaderScrollOffset(0.6, 3, pages(10, 120, 90), { value: 40 }, -1, 0)
    ).toBe(120);
    expect(
      getHeaderScrollOffset(NaN, 3, pages(10, 120, 90), { value: 40 }, -1, 0)
    ).toBe(10);
  });
});
