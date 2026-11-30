/// <reference lib="dom" />

/** How far the pointer moves before a press becomes a drag. */
const SLOP = 6;
/** The share of its speed a glide keeps each millisecond, as a native list does. */
const GLIDE = 0.998;
/** A glide stops below this speed, in points a millisecond. */
const STILL = 0.02;
/** The fastest a glide sets out, about what a hard flick of a finger gives. */
const FASTEST = 4;

/**
 * Lets a mouse drag scroll the list inside `root`, and glide on when it is let
 * go, as a finger does on a phone. A finger is left alone: the browser already
 * scrolls for it. Returns the call that takes it off again.
 */
export function connectDragScroll(root: HTMLElement) {
  const view = root.ownerDocument.defaultView!;
  let start: { y: number; x: number; top: number } | null = null;
  let dragging = false;
  let ignoreClick = false;
  let last = { y: 0, time: 0 };
  let speed = 0;
  let frame = 0;

  const scroller = () =>
    Array.from(root.querySelectorAll<HTMLElement>('*')).find((node) =>
      /^(auto|scroll)$/.test(view.getComputedStyle(node).overflowY)
    ) ?? null;

  function rest() {
    view.cancelAnimationFrame(frame);
    frame = 0;
  }
  function settle() {
    dragging = false;
    start = null;
    root.style.cursor = '';
    root.style.userSelect = '';
  }

  /** Carries on at the speed the drag ended with, slowing as a native list does. */
  function glide(list: HTMLElement) {
    if (view.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let before = view.performance.now();
    const step = (now: number) => {
      const passed = Math.min(64, now - before);
      before = now;
      const top = list.scrollTop;
      list.scrollTop = top + speed * passed;
      speed *= Math.pow(GLIDE, passed);
      // Stops when it has slowed right down, or run into the top or the bottom.
      frame =
        Math.abs(speed) > STILL && list.scrollTop !== top
          ? view.requestAnimationFrame(step)
          : 0;
    };
    frame = view.requestAnimationFrame(step);
  }

  const down = (event: PointerEvent) => {
    rest();
    ignoreClick = false;
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const list = scroller();
    if (!list) return;
    start = { y: event.clientY, x: event.clientX, top: list.scrollTop };
    last = { y: event.clientY, time: event.timeStamp };
    speed = 0;
  };
  const move = (event: PointerEvent) => {
    if (!start || event.pointerType !== 'mouse') return;
    if (event.buttons === 0) {
      settle();
      return;
    }
    const dy = event.clientY - start.y;
    if (!dragging) {
      const dx = event.clientX - start.x;
      if (Math.abs(dy) < SLOP || Math.abs(dy) < Math.abs(dx)) return;
      dragging = true;
      ignoreClick = true;
      root.style.cursor = 'grabbing';
      root.style.userSelect = 'none';
    }
    const list = scroller();
    if (!list) return;
    event.preventDefault();
    list.scrollTop = start.top - dy;
    // The speed of the last stretch of the drag, which the glide sets out with.
    const passed = event.timeStamp - last.time;
    if (passed > 0) {
      speed = 0.7 * ((last.y - event.clientY) / passed) + 0.3 * speed;
      last = { y: event.clientY, time: event.timeStamp };
    }
  };
  const up = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    const dragged = dragging;
    // A pause before letting go ends the drag where it is.
    if (event.timeStamp - last.time > 80) speed = 0;
    speed = Math.max(-FASTEST, Math.min(FASTEST, speed));
    settle();
    const list = dragged ? scroller() : null;
    if (list && Math.abs(speed) > STILL) glide(list);
  };
  // A drag that ends on a card must not also open it.
  const click = (event: MouseEvent) => {
    if (!ignoreClick || event.detail === 0) return;
    ignoreClick = false;
    event.preventDefault();
    event.stopPropagation();
  };
  const dragStart = (event: Event) => {
    if (start) event.preventDefault();
  };

  const capture = { capture: true, passive: false };
  root.addEventListener('pointerdown', down, capture);
  root.addEventListener('pointermove', move, capture);
  view.addEventListener('pointerup', up, true);
  view.addEventListener('pointercancel', settle, true);
  root.addEventListener('click', click, true);
  root.addEventListener('dragstart', dragStart, true);
  root.addEventListener('wheel', rest, { passive: true });
  view.addEventListener('blur', settle);

  return () => {
    rest();
    settle();
    root.removeEventListener('pointerdown', down, true);
    root.removeEventListener('pointermove', move, true);
    view.removeEventListener('pointerup', up, true);
    view.removeEventListener('pointercancel', settle, true);
    root.removeEventListener('click', click, true);
    root.removeEventListener('dragstart', dragStart, true);
    root.removeEventListener('wheel', rest);
    view.removeEventListener('blur', settle);
  };
}
