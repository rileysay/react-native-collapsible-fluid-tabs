export type ListScrollMetrics = {
  contentHeight: number;
  viewportHeight: number;
  enabled: boolean;
  deceleration: number;
};

export const INITIAL_SCROLL_METRICS: ListScrollMetrics = {
  contentHeight: 0,
  viewportHeight: 0,
  enabled: true,
  deceleration: 0.998,
};

export function clampListOffset(offset: number, metrics: ListScrollMetrics) {
  'worklet';
  return Math.max(
    0,
    Math.min(offset, metrics.contentHeight - metrics.viewportHeight)
  );
}
