/** @jest-environment jsdom */
/// <reference lib="dom" />

import { connectDemoRefresh } from '../demoRefresh.web';

let root: HTMLDivElement;
let list: HTMLElement;
let control: ReturnType<typeof connectDemoRefresh>;
let onRefresh: jest.Mock;

function pointer(type: string, x: number, y: number) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    buttons: type === 'pointerup' ? 0 : 1,
  });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  list.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  root = document.createElement('div');
  root.innerHTML =
    '<div data-demo-refresh-header></div><div data-demo-refresh-tabs><div></div></div><div data-fluid-tabs-page="0"><div style="overflow-y:auto"></div></div><span data-demo-refresh-status></span>';
  document.body.append(root);
  Object.defineProperty(root, 'offsetWidth', { value: 360 });
  root.getBoundingClientRect = () => ({ width: 360, top: 0 }) as DOMRect;
  root.querySelector('[data-demo-refresh-header]')!.getBoundingClientRect =
    () => ({ top: 80 }) as DOMRect;
  root.querySelector(
    '[data-demo-refresh-tabs]'
  )!.firstElementChild!.getBoundingClientRect = () =>
    ({ top: 260, bottom: 312 }) as DOMRect;
  list = root.querySelector('[style]')!;
  onRefresh = jest.fn();
  control = connectDemoRefresh(root, {
    stretch: false,
    refreshing: false,
    onRefresh,
  });
});

afterEach(() => {
  control.destroy();
  root.remove();
});

it('refreshes only on release and holds until the controlled refresh finishes', () => {
  pointer('pointerdown', 100, 350);
  expect(pointer('pointermove', 100, 550).defaultPrevented).toBe(true);
  expect(root.dataset.refreshState).toBe('armed');
  expect(onRefresh).not.toHaveBeenCalled();
  pointer('pointerup', 100, 550);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(root.dataset.refreshState).toBe('refreshing');
  expect(root.style.getPropertyValue('--demo-refresh-pull')).toBe('56px');
  control.setRefreshing(true);
  list.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
  expect(root.dataset.refreshState).toBe('refreshing');
  control.setRefreshing(false);
  expect(root.dataset.refreshState).toBe('idle');
});

it('cancels a short pull and suppresses the resulting click on the list item', () => {
  pointer('pointerdown', 100, 350);
  pointer('pointermove', 100, 400);
  pointer('pointerup', 100, 400);
  const click = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    detail: 1,
  });
  list.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(root.dataset.refreshState).toBe('idle');
});

it('leaves horizontal paging, upward drags and scrolled lists to their normal gestures', () => {
  pointer('pointerdown', 100, 350);
  expect(pointer('pointermove', 220, 380).defaultPrevented).toBe(false);
  pointer('pointerup', 220, 380);
  pointer('pointerdown', 100, 350);
  expect(pointer('pointermove', 100, 300).defaultPrevented).toBe(false);
  pointer('pointerup', 100, 300);
  list.scrollTop = 80;
  pointer('pointerdown', 100, 350);
  expect(pointer('pointermove', 100, 550).defaultPrevented).toBe(false);
  pointer('pointerup', 100, 550);
  expect(onRefresh).not.toHaveBeenCalled();
});

it('does not duplicate a pending refresh when pulled a second time', () => {
  for (let i = 0; i < 2; i++) {
    pointer('pointerdown', 100, 350);
    pointer('pointermove', 100, 550);
    pointer('pointerup', 100, 550);
  }
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it('places static refresh below the tabs and stretch refresh below the pinned header', () => {
  control.setRefreshing(true);
  expect(root.style.getPropertyValue('--demo-refresh-top')).toBe('312px');
  control.destroy();
  control = connectDemoRefresh(root, {
    stretch: true,
    refreshing: false,
    safeAreaTop: 58,
    onRefresh,
  });
  control.setRefreshing(true);
  expect(root.style.getPropertyValue('--demo-refresh-top')).toBe('80px');
  expect(root.style.getPropertyValue('--demo-refresh-reveal')).toBe('0px');
});

it('reveals stretch refresh with a short pull when the header starts behind the notch', () => {
  control.destroy();
  root.querySelector('[data-demo-refresh-header]')!.getBoundingClientRect =
    () => ({ top: 0 }) as DOMRect;
  control = connectDemoRefresh(root, {
    stretch: true,
    refreshing: false,
    safeAreaTop: 58,
    onRefresh,
  });
  const spinnerTop = () =>
    parseFloat(root.style.getPropertyValue('--demo-refresh-top')) +
    parseFloat(root.style.getPropertyValue('--demo-refresh-pull')) / 2 +
    parseFloat(root.style.getPropertyValue('--demo-refresh-reveal')) -
    11;

  pointer('pointerdown', 100, 350);
  pointer('pointermove', 100, 370);
  expect(spinnerTop()).toBeLessThan(58);
  pointer('pointermove', 100, 450);
  expect(spinnerTop()).toBeGreaterThanOrEqual(58);
  expect(onRefresh).not.toHaveBeenCalled();
  pointer('pointermove', 100, 510);
  pointer('pointerup', 100, 510);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(spinnerTop()).toBeGreaterThanOrEqual(58);
  expect(root.style.getPropertyValue('--demo-refresh-pull')).toBe('56px');
  control.setRefreshing(false);
  expect(root.style.getPropertyValue('--demo-refresh-reveal')).toBe('0px');
});

it('cancels the visual pull and removes listeners when the tab or mode changes', () => {
  pointer('pointerdown', 100, 350);
  pointer('pointermove', 100, 550);
  control.destroy();
  pointer('pointerup', 100, 550);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(root.style.getPropertyValue('--demo-refresh-pull')).toBe('0px');
});

it('supports a downward touch and cancels cleanly when another finger joins', () => {
  function touch(type: string, y: number, count = 1) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', {
      value: Array.from({ length: count }, () => ({
        clientX: 100,
        clientY: y,
      })),
    });
    list.dispatchEvent(event);
    return event;
  }
  touch('touchstart', 350);
  expect(touch('touchmove', 550).defaultPrevented).toBe(true);
  touch('touchstart', 550, 2);
  touch('touchend', 550, 0);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(root.dataset.refreshState).toBe('idle');
  touch('touchstart', 350);
  touch('touchmove', 550);
  touch('touchend', 550, 0);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it('starts a pull on the header and on the tab bar, but only with the list at its top', () => {
  function pull(from: Element) {
    const fire = (type: string, y: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: y,
        buttons: type === 'pointerup' ? 0 : 1,
      });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      from.dispatchEvent(event);
      return event;
    };
    fire('pointerdown', 120);
    const claimed = fire('pointermove', 320).defaultPrevented;
    fire('pointerup', 320);
    return claimed;
  }
  const header = root.querySelector('[data-demo-refresh-header]')!;
  const tabBar = root.querySelector('[data-demo-refresh-tabs]')!;

  list.scrollTop = 80;
  expect(pull(header)).toBe(false);
  expect(onRefresh).not.toHaveBeenCalled();

  list.scrollTop = 0;
  expect(pull(header)).toBe(true);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  control.setRefreshing(true);
  control.setRefreshing(false);
  expect(pull(tabBar)).toBe(true);
  expect(onRefresh).toHaveBeenCalledTimes(2);
});
