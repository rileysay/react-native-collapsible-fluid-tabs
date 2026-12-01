/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { SharedValue } from 'react-native-reanimated';

import { TabIndexContext, TabsContext } from '../../context';
import type { InternalTabsContextValue } from '../../types';
import { FlashList } from '../FlashList';
import { FlatList } from '../FlatList';
import { LegendList } from '../LegendList';
import type { HeaderHostProps, HeaderPageProps } from '../nativeHeaderViews';
import { ScrollView } from '../ScrollView';
import { SingleHeaderHost } from '../SingleHeader';

type ScrollProps = { children?: ReactNode };
type ListProps = {
  renderScrollComponent?:
    | ((props: ScrollProps) => ReactElement | null)
    | React.ComponentType<ScrollProps>;
};

// Each real scroller is drawn as a scroll-view element. The lists draw theirs
// through renderScrollComponent, as VirtualizedList, LegendList and FlashList
// do.
jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Platform: { OS: 'ios' },
    View: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', { 'data-kind': 'view' }, children),
    ScrollView: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', { 'data-kind': 'scroll-view' }, children),
    StyleSheet: { create: (styles: unknown) => styles },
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
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: {
      View: ({ children }: { children?: ReactNode }) => children ?? null,
      ScrollView: ({ children }: { children?: ReactNode }) =>
        React.createElement('div', { 'data-kind': 'scroll-view' }, children),
      FlatList: ({ renderScrollComponent }: ListProps) =>
        renderScrollComponent
          ? React.createElement(renderScrollComponent, { children: 'Rows' })
          : null,
      createAnimatedComponent: <T,>(component: T) => component,
    },
    useAnimatedStyle: (updater: () => object) => updater(),
    useAnimatedProps: (updater: () => object) => updater(),
  };
});
jest.mock('@legendapp/list/reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    AnimatedLegendList: ({ renderScrollComponent }: ListProps) =>
      renderScrollComponent
        ? React.createElement(renderScrollComponent, { children: 'Rows' })
        : null,
  };
});
jest.mock('@shopify/flash-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    FlashList: ({ renderScrollComponent }: ListProps) =>
      renderScrollComponent
        ? React.createElement(renderScrollComponent, { children: 'Rows' })
        : null,
  };
});
jest.mock('../useAutoRefreshControl', () => ({
  useAutoRefreshControl: () => undefined,
}));
// The native views, as an app built with them has.
jest.mock('../nativeHeaderViews', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    available: true,
    Host: ({ children }: HeaderHostProps) =>
      React.createElement('div', { 'data-kind': 'host' }, children),
    Page: ({ children }: HeaderPageProps) =>
      React.createElement('div', { 'data-kind': 'page' }, children),
  };
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function shared<T>(value: T): SharedValue<T> {
  const result = {
    value,
    modify(fn: (current: T) => T) {
      result.value = fn(result.value);
    },
  };
  return result as SharedValue<T>;
}

const LIST_GESTURE = 3;
const HOST_GESTURE = 7;
const data = [{ id: 'post' }];

const adapters: [string, () => ReactElement][] = [
  [
    'ScrollView',
    () => (
      <ScrollView>
        <span>Row</span>
      </ScrollView>
    ),
  ],
  ['FlatList', () => <FlatList data={data} renderItem={() => null} />],
  ['LegendList', () => <LegendList data={data} renderItem={() => null} />],
  ['FlashList', () => <FlashList data={data} renderItem={() => null} />],
];

let root: Root;
let host: HTMLDivElement;
let context: InternalTabsContextValue;

function render(
  list: ReactElement,
  { enabled, nested = false }: { enabled: boolean; nested?: boolean }
) {
  const activeIndex = shared(0);
  const paging = shared(false);
  const page = (
    <TabIndexContext.Provider value={0}>{list}</TabIndexContext.Provider>
  );
  act(() =>
    root.render(
      <TabsContext.Provider value={context}>
        <SingleHeaderHost
          enabled={enabled}
          activeIndex={activeIndex}
          paging={paging}
        >
          {nested ? (
            <SingleHeaderHost
              enabled={false}
              activeIndex={activeIndex}
              paging={paging}
            >
              {page}
            </SingleHeaderHost>
          ) : (
            page
          )}
        </SingleHeaderHost>
      </TabsContext.Provider>
    )
  );
}

/** The detectors given the list's own gesture. */
function listDetectors() {
  return [
    ...host.querySelectorAll<HTMLElement>(
      `[data-kind="detector"][data-gesture="${LIST_GESTURE}"]`
    ),
  ];
}

beforeEach(() => {
  context = {
    hostNativeGesture: { handlerTag: HOST_GESTURE },
    listNativeGestures: [{ handlerTag: LIST_GESTURE }],
    listRefs: [],
    listMounted: [],
    listScrollMetrics: [
      shared({
        contentHeight: 1000,
        viewportHeight: 600,
        enabled: true,
        deceleration: 0.998,
      }),
    ],
    scrollHandlers: [jest.fn()],
    nativeScrollY: [shared(0)],
    headerHeight: shared(250),
    pinnedHeaderHeight: 0,
    topInset: 0,
    tabBarHeight: 56,
    bottomInset: 0,
    minPageContentHeight: 850,
    pullDownBehavior: 'static',
  } as unknown as InternalTabsContextValue;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe.each(adapters)('Tabs.%s', (_name, List) => {
  // Gesture Handler throws when one gesture is given to two detectors.
  it('puts its scroller in a page of an enabled host, under one detector', () => {
    render(<List />, { enabled: true });
    const detectors = listDetectors();
    expect(detectors).toHaveLength(1);
    const detector = detectors[0]!;
    // The detector's only child is the scroller, so the gesture binds to it.
    expect(detector.children).toHaveLength(1);
    expect(detector.firstElementChild?.getAttribute('data-kind')).toBe(
      'scroll-view'
    );
    // The page registers that scroller with the host above it.
    expect(detector.parentElement?.getAttribute('data-kind')).toBe('page');
    expect(detector.closest('[data-kind="host"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-kind="page"]')).toHaveLength(1);
  });

  it('keeps its own detector, and no page, when the host is not enabled', () => {
    render(<List />, { enabled: false });
    const detectors = listDetectors();
    expect(detectors).toHaveLength(1);
    expect(
      detectors[0]!.querySelector('[data-kind="scroll-view"]')
    ).not.toBeNull();
    expect(host.querySelector('[data-kind="page"]')).toBeNull();
    expect(host.querySelector('[data-kind="host"]')).toBeNull();
  });

  // A container in a page of another says so for its own lists only.
  it('does not register with an enabled host around its own container', () => {
    render(<List />, { enabled: true, nested: true });
    expect(host.querySelector('[data-kind="host"]')).not.toBeNull();
    const detectors = listDetectors();
    expect(detectors).toHaveLength(1);
    expect(
      detectors[0]!.querySelector('[data-kind="scroll-view"]')
    ).not.toBeNull();
    expect(host.querySelector('[data-kind="page"]')).toBeNull();
  });
});
