import type { SpringConfig } from '../types';

type PagerSpring = Required<SpringConfig>;
export const DEFAULT_SPRING: PagerSpring = {
  damping: 30,
  stiffness: 200,
  mass: 1,
  overshootClamping: true,
};

// The settle after a swipe, fitted to how the page was let go. The spring
// above, taking over from a fast flick with little of the way left, brakes
// hardest in the very first frame, just after the finger was still speeding
// the page up, and some flicks it stops dead at the end. A critically damped
// spring whose frequency is 2 × speed / distance left takes the page over at
// the finger's speed without braking, slows it smoothly and never passes where
// it stops. It is never softer than the spring above, so a slow release moves
// as before. It is never stiffer than MAX_SETTLE_OMEGA, which only touches
// settles over in two to four frames anyway, as a bound on a glitch in the
// reported speed.
//
// Reanimated ends a spring once its energy is a set share of what it started
// with, which for a settle across the page leaves it running, out of sight,
// for up to most of a second after the page looks still. While it runs the
// pager counts as paging. So the share is set to end it once the page is
// within SETTLE_DONE_WITHIN of where it stops, the last of that a step too
// small to see.
//
// A spring set by duration, or one that bounces, is used as given.
const MAX_SETTLE_OMEGA = 120;
const SETTLE_DONE_WITHIN = 0.1;

type SettleSpring = PagerSpring & { energyThreshold?: number };

/**
 * The spring for one settle. `distance` is how far the page has to go to where
 * it stops (target minus position) and `velocity` how fast it was let go, in
 * points per second, both along translateX.
 */
export function fitSettleSpring(
  spring: PagerSpring,
  distance: number,
  velocity: number
): SettleSpring {
  'worklet';
  // springConfig's type offers neither of these, but withSpring takes both,
  // and nothing stops a caller passing them through.
  const { duration, dampingRatio } = spring as {
    duration?: number;
    dampingRatio?: number;
  };
  if (duration || dampingRatio) return spring;
  const mass = spring.mass ?? 1;
  const omega0 = Math.sqrt(spring.stiffness / mass);
  if (!(spring.damping >= 2 * omega0 * mass)) return spring;
  let fitted = spring;
  // Speed pointing away from where the page settles is dropped by Reanimated,
  // so only speed toward it is fitted to.
  if (distance * velocity > 0) {
    const omega = Math.min(
      Math.max((2 * Math.abs(velocity)) / Math.abs(distance), omega0),
      MAX_SETTLE_OMEGA
    );
    if (omega > omega0) {
      fitted = {
        ...spring,
        mass: 1,
        stiffness: omega * omega,
        // Reanimated runs any damping ratio of 1 or more with one formula, in
        // which only the frequency counts. A hair over 1 keeps rounding from
        // tipping it into the formula that bounces.
        damping: 2.002 * omega,
      };
    }
  }
  // The energy Reanimated starts from, with the same speed it is given, and
  // the energy of a page at rest SETTLE_DONE_WITHIN short of where it stops.
  // Reanimated ends the spring once what is left, in moving and in distance
  // together, is no more than that, so the page is then within that distance.
  const k = fitted.stiffness;
  const m = fitted.mass ?? 1;
  const start = 0.5 * k * distance * distance + 0.5 * m * velocity * velocity;
  if (!(start > 0)) return fitted;
  return {
    ...fitted,
    energyThreshold: Math.max(
      6e-9,
      (0.5 * k * SETTLE_DONE_WITHIN * SETTLE_DONE_WITHIN) / start
    ),
  };
}
