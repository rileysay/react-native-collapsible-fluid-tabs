/// <reference lib="dom" />

const THRESHOLD = 64;
const HOLD = 56;

type Options = {
  stretch: boolean;
  refreshing: boolean;
  safeAreaTop?: number;
  onRefresh: () => void;
};

type Pull = {
  x: number;
  y: number;
  scale: number;
  scroller: HTMLElement;
  claimed: boolean;
};

/** Browser-only presentation for the examples, not a library refresh driver. */
export function connectDemoRefresh(root: HTMLElement, options: Options) {
  let pull: Pull | null = null;
  let distance = 0;
  let obscuredTop = 0;
  let refreshing = options.refreshing;
  let pending = false;
  let ignoreClick = false;
  const status = root.querySelector<HTMLElement>('[data-demo-refresh-status]');
  const view = root.ownerDocument.defaultView!;

  function scrollerAtTop() {
    const page = root.querySelector(
      '[data-fluid-tabs-page]:not([aria-hidden="true"])'
    );
    if (!page) return null;
    const scroller = Array.from(page.querySelectorAll<HTMLElement>('*')).find(
      (node) => /^(auto|scroll)$/.test(view.getComputedStyle(node).overflowY)
    );
    return scroller && scroller.scrollTop <= 1 ? scroller : null;
  }

  function placeIndicator() {
    const bounds = root.getBoundingClientRect();
    const scale = bounds.width / root.offsetWidth || 1;
    const tabBar = root.querySelector(
      '[data-demo-refresh-tabs]'
    )?.firstElementChild;
    const header = root.querySelector('[data-demo-refresh-header]');
    const anchor = options.stretch ? (header ?? tabBar) : tabBar;
    if (!anchor) return scale;
    const rect = anchor.getBoundingClientRect();
    // Remove the preview translation when grabbing an already-visible refresh.
    const edge = options.stretch ? rect.top - distance * scale : rect.bottom;
    const top = (edge - bounds.top) / scale;
    const safeTop = Math.max(
      0,
      (options.safeAreaTop ?? 0) - bounds.top / scale
    );
    obscuredTop = options.stretch ? Math.max(0, safeTop - top) : 0;
    root.style.setProperty('--demo-refresh-top', `${top}px`);
    return scale;
  }

  function show(next: number, animate: boolean) {
    distance = next;
    root.style.setProperty(
      '--demo-refresh-duration',
      animate ? '220ms' : '0ms'
    );
    root.style.setProperty('--demo-refresh-pull', `${next}px`);
    // Emerge from behind the notch during the pull, without fixing the spinner
    // below it or making the header and list travel farther.
    root.style.setProperty(
      '--demo-refresh-reveal',
      `${obscuredTop * Math.min(1, next / HOLD)}px`
    );
    root.style.setProperty('--demo-refresh-rotation', `${next * 3}deg`);
    root.style.setProperty(
      '--demo-refresh-opacity',
      String(Math.min(1, next / 32))
    );
    const state =
      next === 0
        ? 'idle'
        : refreshing || pending
          ? 'refreshing'
          : next >= THRESHOLD
            ? 'armed'
            : 'pulling';
    root.dataset.refreshState = state;
    if (status) {
      const label =
        state === 'refreshing'
          ? 'Refreshing'
          : state === 'armed'
            ? 'Release to refresh'
            : '';
      if (status.textContent !== label) status.textContent = label;
    }
  }

  function cancel() {
    pull = null;
    show(0, true);
  }

  function begin(target: EventTarget | null, x: number, y: number) {
    ignoreClick = false;
    const element = target instanceof view.Element ? target : null;
    const scroller = scrollerAtTop();
    // A pull can start anywhere on the screen while the list is at its top:
    // on the list, or on the header and the tab bar above it, as it can on a
    // phone.
    if (
      !element ||
      !scroller ||
      !root.contains(element) ||
      element.closest(
        'input, textarea, select, [contenteditable="true"], [role="slider"], [role="switch"]'
      )
    ) {
      cancel();
      return;
    }
    // Nested scrolling controls keep their own gestures.
    for (
      let node: Element | null = element;
      node && node !== scroller && node !== root;
      node = node.parentElement
    ) {
      const style = view.getComputedStyle(node);
      if (
        (/auto|scroll/.test(style.overflowY) &&
          node.scrollHeight > node.clientHeight) ||
        (/auto|scroll/.test(style.overflowX) &&
          node.scrollWidth > node.clientWidth)
      )
        return;
    }
    pull = { x, y, scale: placeIndicator(), scroller, claimed: false };
  }

  function move(event: Event, x: number, y: number) {
    if (!pull) return;
    const dx = (x - pull.x) / pull.scale;
    const dy = (y - pull.y) / pull.scale;
    if (!pull.claimed) {
      if (
        pull.scroller.scrollTop > 1 ||
        dy < -6 ||
        (Math.abs(dx) >= 8 && Math.abs(dx) > dy)
      ) {
        cancel();
        return;
      }
      if (dy < 8 || dy < Math.abs(dx) * 1.3) return;
      pull.claimed = true;
      ignoreClick = true;
    }
    event.preventDefault();
    // Gesture Handler still needs the move to cancel a pressed photo or row.
    // Resistance grows with distance; 150 points of drag reaches the threshold.
    show(128 * (1 - Math.exp(-Math.max(0, dy) / 210)), false);
  }

  function finish(event: Event) {
    if (!pull) return;
    const claimed = pull.claimed;
    pull = null;
    if (!claimed) return;
    event.preventDefault();
    if (distance < THRESHOLD && !refreshing && !pending) {
      show(0, true);
      return;
    }
    const start = !refreshing && !pending;
    pending = start || pending;
    show(HOLD, true);
    if (start) {
      try {
        options.onRefresh();
      } catch (error) {
        pending = false;
        show(0, true);
        throw error;
      }
    }
  }

  const pointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    begin(event.target, event.clientX, event.clientY);
  };
  const pointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    if (event.buttons === 0) {
      if (pull) cancel();
    } else move(event, event.clientX, event.clientY);
  };
  const pointerUp = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') finish(event);
  };
  const pointerCancel = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') cancel();
  };
  const touchStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !touch) cancel();
    else begin(event.target, touch.clientX, touch.clientY);
  };
  const touchMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !touch) cancel();
    else move(event, touch.clientX, touch.clientY);
  };
  const click = (event: MouseEvent) => {
    if (!ignoreClick || event.detail === 0) return;
    ignoreClick = false;
    event.preventDefault();
    event.stopPropagation();
  };
  const dragStart = (event: Event) => {
    if (pull) event.preventDefault();
  };
  const scroll = () => {
    if (distance > 0 && !scrollerAtTop()) cancel();
  };
  const capture = { capture: true, passive: false };
  root.addEventListener('pointerdown', pointerDown, capture);
  root.addEventListener('pointermove', pointerMove, capture);
  view.addEventListener('pointerup', pointerUp, true);
  view.addEventListener('pointercancel', pointerCancel, true);
  root.addEventListener('touchstart', touchStart, capture);
  root.addEventListener('touchmove', touchMove, capture);
  root.addEventListener('touchend', finish, capture);
  root.addEventListener('touchcancel', cancel, capture);
  root.addEventListener('click', click, true);
  root.addEventListener('dragstart', dragStart, true);
  root.addEventListener('scroll', scroll, true);
  root.addEventListener('wheel', cancel, { passive: true });
  view.addEventListener('blur', cancel);

  return {
    setRefreshing(value: boolean) {
      const started = value && !refreshing && !pending;
      refreshing = value;
      pending = false;
      if (started && scrollerAtTop()) {
        placeIndicator();
        show(HOLD, true);
      } else if (!value && !pull) show(0, true);
    },
    destroy() {
      root.removeEventListener('pointerdown', pointerDown, true);
      root.removeEventListener('pointermove', pointerMove, true);
      view.removeEventListener('pointerup', pointerUp, true);
      view.removeEventListener('pointercancel', pointerCancel, true);
      root.removeEventListener('touchstart', touchStart, true);
      root.removeEventListener('touchmove', touchMove, true);
      root.removeEventListener('touchend', finish, true);
      root.removeEventListener('touchcancel', cancel, true);
      root.removeEventListener('click', click, true);
      root.removeEventListener('dragstart', dragStart, true);
      root.removeEventListener('scroll', scroll, true);
      root.removeEventListener('wheel', cancel);
      view.removeEventListener('blur', cancel);
      pull = null;
      show(0, false);
    },
  };
}
