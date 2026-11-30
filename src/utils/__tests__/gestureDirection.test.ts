import {
  DEFAULT_SWIPE_ACTIVATION,
  DEFAULT_SWIPE_DIRECTION_RATIO,
  DEFAULT_SWIPE_FAIL,
  GLIDE_SCROLL_DISTANCE,
  glideYieldsToScroll,
  resolvePanDirection,
  type DirectionConfig,
} from '../gestureDirection';

const config: DirectionConfig = {
  horizontalDistance: DEFAULT_SWIPE_ACTIVATION,
  verticalDistance: DEFAULT_SWIPE_FAIL,
  ratio: DEFAULT_SWIPE_DIRECTION_RATIO,
};

describe('resolvePanDirection', () => {
  it('waits while a touch has not moved far enough either way', () => {
    expect(resolvePanDirection(0, 0, config)).toBe('undecided');
    expect(resolvePanDirection(14.9, 0, config)).toBe('undecided');
    expect(resolvePanDirection(0, 9.9, config)).toBe('undecided');
  });

  it('takes a touch as a swipe once it is far enough and clearly sideways', () => {
    expect(resolvePanDirection(15, 0, config)).toBe('horizontal');
    expect(resolvePanDirection(-15, 0, config)).toBe('horizontal');
    // At least 1.4 times as far across as down.
    expect(resolvePanDirection(-18, 12, config)).toBe('horizontal');
    expect(resolvePanDirection(-16, 12, config)).toBe('undecided');
  });

  it('takes a touch as a scroll once it is far enough and clearly up or down', () => {
    expect(resolvePanDirection(0, 10, config)).toBe('vertical');
    expect(resolvePanDirection(0, -10, config)).toBe('vertical');
    // At least 1.4 times as far up or down as across.
    expect(resolvePanDirection(10, -15, config)).toBe('vertical');
    expect(resolvePanDirection(10, -13, config)).toBe('undecided');
  });

  it('counts an unclear diagonal as a scroll a third past the larger distance', () => {
    // 20 points by default: 15 * 4 / 3.
    expect(resolvePanDirection(19.9, 19.9, config)).toBe('undecided');
    expect(resolvePanDirection(20, 20, config)).toBe('vertical');
    expect(resolvePanDirection(-20, 16, config)).toBe('vertical');
    expect(resolvePanDirection(16, -20, config)).toBe('vertical');

    // Whichever of the two distances is the larger sets it.
    const wide = { ...config, horizontalDistance: 30 };
    expect(resolvePanDirection(39.9, 39.9, wide)).toBe('undecided');
    expect(resolvePanDirection(40, 40, wide)).toBe('vertical');
    const tall = { ...config, verticalDistance: 24 };
    expect(resolvePanDirection(31.9, 31.9, tall)).toBe('undecided');
    expect(resolvePanDirection(32, 32, tall)).toBe('vertical');
  });

  it('never makes a swipe of an unclear diagonal, however far it goes', () => {
    for (let travel = 1; travel <= 200; travel += 1) {
      expect(resolvePanDirection(travel, travel, config)).not.toBe(
        'horizontal'
      );
      expect(resolvePanDirection(travel * 1.39, travel, config)).not.toBe(
        'horizontal'
      );
    }
  });
});

describe('glideYieldsToScroll', () => {
  it('leaves a touch to a gliding list once it has moved a few points up or down', () => {
    expect(GLIDE_SCROLL_DISTANCE).toBe(4);
    expect(glideYieldsToScroll(0, 3.9, config)).toBe(false);
    expect(glideYieldsToScroll(0, 4, config)).toBe(true);
    expect(glideYieldsToScroll(0, -4, config)).toBe(true);
    // No further sideways than up or down.
    expect(glideYieldsToScroll(-4, 4, config)).toBe(true);
    expect(glideYieldsToScroll(4.1, 4, config)).toBe(false);
  });

  it('leaves a touch that leans sideways to the list once it is seen not to be a swipe', () => {
    // More across than down, so not the list's yet, and not far enough across
    // to be judged.
    expect(glideYieldsToScroll(14.9, 12, config)).toBe(false);
    // Far enough across, and less than 1.4 times as far across as down.
    expect(glideYieldsToScroll(15, 12, config)).toBe(true);
    expect(glideYieldsToScroll(-15, -12, config)).toBe(true);
    // Clearly sideways: the pager's.
    expect(glideYieldsToScroll(15, 10, config)).toBe(false);
    expect(resolvePanDirection(15, 10, config)).toBe('horizontal');
  });

  it('judges by the configured activation distance and ratio', () => {
    const custom = { horizontalDistance: 30, ratio: 2 };
    expect(glideYieldsToScroll(29, 20, custom)).toBe(false);
    expect(glideYieldsToScroll(30, 20, custom)).toBe(true);
    expect(glideYieldsToScroll(40, 20, custom)).toBe(false);
  });

  it('never gives the list a touch the pager would take', () => {
    for (let x = -40; x <= 40; x += 0.5) {
      for (let y = -40; y <= 40; y += 0.5) {
        if (glideYieldsToScroll(x, y, config)) {
          expect(resolvePanDirection(x, y, config)).not.toBe('horizontal');
        }
      }
    }
  });
});

/**
 * What the pager makes of a finger moving in a straight line `degrees` off
 * straight down, as useDirectionalPan does with the pager's yieldEarly: asked
 * every half point, it gives the touch to the list, takes it as a swipe, or
 * waits. Returns which, and how far the finger had gone.
 */
function decide(degrees: number, gliding: boolean) {
  const angle = (degrees * Math.PI) / 180;
  for (let travel = 0.5; travel <= 60; travel += 0.5) {
    const x = Math.sin(angle) * travel;
    const y = Math.cos(angle) * travel;
    if (gliding && glideYieldsToScroll(x, y, config)) {
      return { to: 'list' as const, travel };
    }
    const direction = resolvePanDirection(x, y, config);
    if (direction === 'vertical') return { to: 'list' as const, travel };
    if (direction === 'horizontal') return { to: 'pager' as const, travel };
  }
  return { to: 'nobody' as const, travel: 60 };
}

describe('a finger moving in a straight line', () => {
  it('on a list at rest waits for the pager', () => {
    // Straight down: the pager gives up at 10 points.
    expect(decide(0, false)).toEqual({ to: 'list', travel: 10 });
    // A thumb's arc, 45 degrees off: not clearly either way until 20 points
    // across and down, 28.5 along the finger's path.
    expect(decide(45, false)).toEqual({ to: 'list', travel: 28.5 });
    // Clearly sideways: the pager takes it at 15 points across.
    const sideways = decide(80, false);
    expect(sideways.to).toBe('pager');
    expect(sideways.travel).toBeLessThan(16);
  });

  it('on a gliding list is a scroll again within a few points', () => {
    for (const degrees of [0, 10, 20, 30, 40, 45]) {
      const { to, travel } = decide(degrees, true);
      expect(to).toBe('list');
      expect(travel).toBeLessThanOrEqual(GLIDE_SCROLL_DISTANCE * 1.5);
    }
  });

  it('on a gliding list goes to the list sooner when it leans sideways', () => {
    // More across than down, yet not 1.4 times as much. Gliding, the list has
    // it once it is 15 points across, 20 along the finger's path; at rest it
    // waits until 20 across, 26.5 along the path.
    expect(decide(50, true)).toEqual({ to: 'list', travel: 20 });
    expect(decide(50, false)).toEqual({ to: 'list', travel: 26.5 });
  });

  it('is never left undecided past 20 points across or down', () => {
    for (let degrees = 0; degrees <= 90; degrees += 1) {
      const { to, travel } = decide(degrees, false);
      expect(to).not.toBe('nobody');
      expect(travel).toBeLessThanOrEqual(20 * Math.SQRT2 + 0.5);
    }
  });

  it('still pages when it is clearly sideways on a gliding list', () => {
    for (const degrees of [60, 70, 80, 90]) {
      expect(decide(degrees, true)).toEqual(decide(degrees, false));
      expect(decide(degrees, true).to).toBe('pager');
    }
  });
});
