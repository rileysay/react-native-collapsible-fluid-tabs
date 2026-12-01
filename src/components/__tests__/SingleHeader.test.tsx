/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Platform } from 'react-native';
import type { NativeGesture } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';

import { TabIndexContext, TabsContext } from '../../context';
import type { InternalTabsContextValue } from '../../types';
import type { HeaderHostProps, HeaderPageProps } from '../nativeHeaderViews';
import {
  canUseNativeHeaderScroll,
  SingleHeaderHost,
  SingleHeaderPage,
  useSingleHeaderScrollComponent,
  warnIfNativeHeaderViewsMissing,
} from '../SingleHeader';

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Platform: { OS: 'ios' },
    View: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', { 'data-kind': 'view' }, children),
  };
});
jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    GestureDetector: ({
      gesture,
      children,
    }: {
      gesture: { handlerTag: number };
      children?: ReactNode;
    }) =>
      React.createElement(
        'div',
        { 'data-kind': 'detector', 'data-gesture': gesture.handlerTag },
        children
      ),
  };
});
jest.mock('react-native-reanimated', () => ({
  useAnimatedProps: (updater: () => object) => updater(),
}));
// The native views, as an app built with them has. Whether it has them is
// up to each test.
let mockAvailable = true;
const mockHostProps: object[] = [];
const mockPageProps: object[] = [];
jest.mock('../nativeHeaderViews', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    get available() {
      return mockAvailable;
    },
    Host: ({ children, ...props }: HeaderHostProps) => {
      mockHostProps.push(props);
      return React.createElement('div', { 'data-kind': 'host' }, children);
    },
    Page: ({ children, ...props }: HeaderPageProps) => {
      mockPageProps.push(props);
      return React.createElement('div', { 'data-kind': 'page' }, children);
    },
  };
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const activeIndex = { value: 1.4 } as SharedValue<number>;
const paging = { value: true } as SharedValue<boolean>;
const hostGesture = { handlerTag: 7 };
const listGesture = { handlerTag: 3 } as unknown as NativeGesture;
const context = {
  hostNativeGesture: hostGesture,
} as unknown as InternalTabsContextValue;

let host: HTMLDivElement;
let root: Root;

function render(element: ReactElement) {
  act(() =>
    root.render(
      <TabsContext.Provider value={context}>{element}</TabsContext.Provider>
    )
  );
  return host.innerHTML;
}

function renderContainer(enabled: boolean) {
  return render(
    <SingleHeaderHost
      enabled={enabled}
      activeIndex={activeIndex}
      paging={paging}
    >
      <TabIndexContext.Provider value={2}>
        <SingleHeaderPage>
          <span>Row</span>
        </SingleHeaderPage>
      </TabIndexContext.Provider>
    </SingleHeaderHost>
  );
}

let renderScroll: ((props: object) => ReactElement | null) | undefined;

function ScrollRenderer({
  render: renderList,
}: {
  render: (props: object) => ReactElement | null;
}) {
  renderScroll = useSingleHeaderScrollComponent(renderList, listGesture);
  return renderScroll ? renderScroll({}) : null;
}

beforeEach(() => {
  Platform.OS = 'ios';
  mockAvailable = true;
  mockHostProps.length = 0;
  mockPageProps.length = 0;
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  Platform.OS = 'ios';
});

// Then the header and tab bar are drawn inside each page's own scroll view,
// which the container arranges (see ContainerNativeHeader.test.tsx).
it('is a plain view, with pages and lists left as they are, when not enabled', () => {
  expect(renderContainer(false)).toBe(
    '<div data-kind="view"><span>Row</span></div>'
  );

  const list = jest.fn(() => <ul />);
  expect(
    render(
      <SingleHeaderHost
        enabled={false}
        activeIndex={activeIndex}
        paging={paging}
      >
        <ScrollRenderer render={list} />
      </SingleHeaderHost>
    )
  ).toBe('<div data-kind="view"><ul></ul></div>');
  expect(renderScroll).toBe(list);
  expect(mockHostProps).toEqual([]);
  expect(mockPageProps).toEqual([]);
});

it('hosts the pages in the native views, under the host gesture, when enabled', () => {
  // The detector's only child is the host, so the gesture binds to the host.
  expect(renderContainer(true)).toBe(
    '<div data-kind="view"><div data-kind="detector" data-gesture="7"><div data-kind="host"><div data-kind="page"><span>Row</span></div></div></div></div>'
  );
  // The root takes the container's style, and the host fills it.
  expect(mockHostProps.at(-1)).toEqual({
    animatedProps: { activePageIndex: 1, paging: true },
    style: { flex: 1 },
    collapsable: false,
  });
  expect(mockPageProps.at(-1)).toEqual({
    pageIndex: 2,
    style: { flex: 1 },
    collapsable: false,
  });
});

it('puts each list in a page of the host, under its own gesture', () => {
  const list = jest.fn(() => <ul />);
  expect(
    render(
      <SingleHeaderHost enabled activeIndex={activeIndex} paging={paging}>
        <TabIndexContext.Provider value={1}>
          <ScrollRenderer render={list} />
        </TabIndexContext.Provider>
      </SingleHeaderHost>
    )
  ).toBe(
    '<div data-kind="view"><div data-kind="detector" data-gesture="7"><div data-kind="host"><div data-kind="page"><div data-kind="detector" data-gesture="3"><ul></ul></div></div></div></div></div>'
  );
  expect(renderScroll).not.toBe(list);
  expect(mockPageProps.at(-1)).toMatchObject({ pageIndex: 1 });
});

// A drag on any view in the host scrolls the active list.
it('draws what is outside the host after it, beside it', () => {
  for (const enabled of [true, false]) {
    const html = render(
      <SingleHeaderHost
        enabled={enabled}
        activeIndex={activeIndex}
        paging={paging}
        outsideHost={<b>Bar</b>}
      >
        <span>Pages</span>
      </SingleHeaderHost>
    );
    expect(html).toBe(
      enabled
        ? '<div data-kind="view"><div data-kind="detector" data-gesture="7"><div data-kind="host"><span>Pages</span></div></div><b>Bar</b></div>'
        : '<div data-kind="view"><span>Pages</span><b>Bar</b></div>'
    );
  }
});

it('keeps a container in a page of another to its own pages', () => {
  expect(
    render(
      <SingleHeaderHost enabled activeIndex={activeIndex} paging={paging}>
        <SingleHeaderHost
          enabled={false}
          activeIndex={activeIndex}
          paging={paging}
        >
          <SingleHeaderPage>
            <span>Row</span>
          </SingleHeaderPage>
        </SingleHeaderHost>
      </SingleHeaderHost>
    )
  ).toBe(
    '<div data-kind="view"><div data-kind="detector" data-gesture="7"><div data-kind="host"><div data-kind="view"><span>Row</span></div></div></div></div>'
  );
  expect(mockPageProps).toEqual([]);
});

it('is offered only on iOS, with the native views in the app', () => {
  expect(canUseNativeHeaderScroll()).toBe(true);

  mockAvailable = false;
  expect(canUseNativeHeaderScroll()).toBe(false);

  mockAvailable = true;
  for (const platform of ['android', 'web'] as const) {
    Platform.OS = platform;
    expect(canUseNativeHeaderScroll()).toBe(false);
  }
});

// An app built with 1.x of the library, or Expo Go, has no native views, and
// the prop then changes nothing on screen.
it('warns once in development when the iOS app lacks the native views', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const scope = globalThis as { __DEV__?: boolean };
  const dev = scope.__DEV__;
  try {
    scope.__DEV__ = true;
    warnIfNativeHeaderViewsMissing();
    mockAvailable = false;
    for (const platform of ['android', 'web'] as const) {
      Platform.OS = platform;
      warnIfNativeHeaderViewsMissing();
    }
    Platform.OS = 'ios';
    scope.__DEV__ = false;
    warnIfNativeHeaderViewsMissing();
    expect(warn).not.toHaveBeenCalled();

    scope.__DEV__ = true;
    warnIfNativeHeaderViewsMissing();
    warnIfNativeHeaderViewsMissing();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('nativeHeaderScroll');
  } finally {
    scope.__DEV__ = dev;
    warn.mockRestore();
  }
});
