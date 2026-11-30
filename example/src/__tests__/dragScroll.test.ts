/** @jest-environment jsdom */
/// <reference lib="dom" />

import { connectDragScroll } from '../dragScroll.web';

let root: HTMLDivElement;
let list: HTMLElement;
let card: HTMLElement;
let disconnect: () => void;

function pointer(type: string, x: number, y: number, pointerType = 'mouse') {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
    clientY: y,
    buttons: type === 'pointerup' ? 0 : 1,
  });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  card.dispatchEvent(event);
  return event;
}

function click() {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    detail: 1,
  });
  card.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  // The test page has no media queries. Asking for reduced motion also keeps
  // a release from gliding, so each position is exactly where the drag left it.
  window.matchMedia = () => ({ matches: true }) as MediaQueryList;
  root = document.createElement('div');
  root.innerHTML = '<div style="overflow-y:auto"><button></button></div>';
  document.body.append(root);
  list = root.firstElementChild as HTMLElement;
  card = list.firstElementChild as HTMLElement;
  list.scrollTop = 200;
  disconnect = connectDragScroll(root);
});

afterEach(() => {
  disconnect();
  root.remove();
});

it('scrolls the list by as far as the mouse is dragged', () => {
  pointer('pointerdown', 100, 300);
  expect(pointer('pointermove', 100, 220).defaultPrevented).toBe(true);
  expect(list.scrollTop).toBe(280);
  pointer('pointermove', 100, 340);
  expect(list.scrollTop).toBe(160);
});

it('does not open the card a drag ends on, and lets a plain click through', () => {
  pointer('pointerdown', 100, 300);
  pointer('pointermove', 100, 240);
  pointer('pointerup', 100, 240);
  expect(click().defaultPrevented).toBe(true);

  pointer('pointerdown', 100, 300);
  pointer('pointermove', 102, 303);
  pointer('pointerup', 102, 303);
  expect(click().defaultPrevented).toBe(false);
  expect(list.scrollTop).toBe(260);
});

it('leaves sideways drags and fingers alone', () => {
  pointer('pointerdown', 100, 300);
  expect(pointer('pointermove', 180, 310).defaultPrevented).toBe(false);
  pointer('pointerup', 180, 310);
  expect(list.scrollTop).toBe(200);

  pointer('pointerdown', 100, 300, 'touch');
  expect(pointer('pointermove', 100, 200, 'touch').defaultPrevented).toBe(
    false
  );
  expect(list.scrollTop).toBe(200);
});

it('stops answering once it is disconnected', () => {
  disconnect();
  pointer('pointerdown', 100, 300);
  pointer('pointermove', 100, 200);
  expect(list.scrollTop).toBe(200);
});
