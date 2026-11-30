/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Platform } from 'react-native';
import type { NativeGesture } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';

import { TabIndexContext } from '../../context';
import {
  isNativeHeaderScrollEnabled,
  registerNativeHeaderScroll,
  SingleHeaderHost,
  SingleHeaderPage,
  useSingleHeaderScrollComponent,
  type NativeHeaderScrollHostProps,
  type NativeHeaderScrollPageProps,
} from '../SingleHeader';

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Platform: { OS: 'ios' },
    View: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', { 'data-kind': 'view' }, children),
  };
});
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: {
      // A new component each time, as Reanimated makes: rendered in place of
      // an earlier one, it mounts everything under it again.
      createAnimatedComponent:
        (Component: React.ComponentType<object>) => (props: object) =>
          React.createElement(Component, props),
    },
    useAnimatedProps: (updater: () => object) => updater(),
  };
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type HostElementProps = Partial<NativeHeaderScrollHostProps> & {
  animatedProps?: Partial<NativeHeaderScrollHostProps>;
};

const hostProps: HostElementProps[] = [];
const pageProps: NativeHeaderScrollPageProps[] = [];

function Host(props: NativeHeaderScrollHostProps) {
  const { children, ...rest } = props as HostElementProps;
  hostProps.push(rest);
  return <div data-kind="host">{children}</div>;
}

function Page({ children, ...props }: NativeHeaderScrollPageProps) {
  pageProps.push(props);
  return <div data-kind="page">{children}</div>;
}

const activeIndex = { value: 1.4 } as SharedValue<number>;
const paging = { value: true } as SharedValue<boolean>;
const nativeGesture = {} as NativeGesture;

let host: HTMLDivElement;
let root: Root;

function renderContainer() {
  act(() =>
    root.render(
      <SingleHeaderHost activeIndex={activeIndex} paging={paging}>
        <TabIndexContext.Provider value={2}>
          <SingleHeaderPage>
            <span>Row</span>
          </SingleHeaderPage>
        </TabIndexContext.Provider>
      </SingleHeaderHost>
    )
  );
  return host.innerHTML;
}

let renderScroll: ((props: object) => ReactElement | null) | undefined;

function ScrollRenderer({
  render,
}: {
  render: (props: object) => ReactElement | null;
}) {
  renderScroll = useSingleHeaderScrollComponent(render, nativeGesture);
  return null;
}

beforeEach(() => {
  Platform.OS = 'ios';
  hostProps.length = 0;
  pageProps.length = 0;
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  Platform.OS = 'ios';
  registerNativeHeaderScroll(null);
});

// Until then the header and tab bar are drawn inside each page's own scroll
// view, which the container arranges (see ContainerNativeHeader.test.tsx).
it('is a plain view, with pages and lists left as they are, until native views are registered', () => {
  expect(isNativeHeaderScrollEnabled()).toBe(false);
  expect(renderContainer()).toBe(
    '<div data-kind="view"><span>Row</span></div>'
  );

  const render = jest.fn(() => <div />);
  act(() => root.render(<ScrollRenderer render={render} />));
  expect(renderScroll).toBe(render);
  expect(hostProps).toEqual([]);
  expect(pageProps).toEqual([]);
});

it('hosts the pages in the registered native views', () => {
  registerNativeHeaderScroll({ Host, Page });
  expect(isNativeHeaderScrollEnabled()).toBe(true);
  expect(renderContainer()).toBe(
    '<div data-kind="host"><div data-kind="page"><span>Row</span></div></div>'
  );
  expect(hostProps.at(-1)).toEqual({
    animatedProps: { activePageIndex: 1, paging: true },
    collapsable: false,
  });
  expect(pageProps.at(-1)).toEqual({
    pageIndex: 2,
    style: { flex: 1 },
    collapsable: false,
  });

  const render = jest.fn(() => <div />);
  act(() => root.render(<ScrollRenderer render={render} />));
  expect(renderScroll).not.toBe(render);

  registerNativeHeaderScroll(null);
  expect(isNativeHeaderScrollEnabled()).toBe(false);
});

it('ignores registration on other platforms', () => {
  for (const platform of ['android', 'web'] as const) {
    Platform.OS = platform;
    registerNativeHeaderScroll({ Host, Page });
    expect(isNativeHeaderScrollEnabled()).toBe(false);
  }
});

// A container reads the registration as it renders, so one already on screen
// does not follow a change to it.
describe('a registration made while a container is on screen', () => {
  const runtime = globalThis as typeof globalThis & { __DEV__?: boolean };
  let warn: jest.SpiedFunction<typeof console.warn>;

  beforeEach(() => {
    runtime.__DEV__ = true;
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    delete runtime.__DEV__;
  });

  it('warns in development', () => {
    renderContainer();
    registerNativeHeaderScroll({ Host, Page });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('registerNativeHeaderScroll')
    );
    // Taking it away again is as late.
    registerNativeHeaderScroll(null);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('says nothing before a container renders or after the last one has gone', () => {
    registerNativeHeaderScroll({ Host, Page });
    renderContainer();
    act(() => root.unmount());
    root = createRoot(host);
    registerNativeHeaderScroll(null);
    expect(warn).not.toHaveBeenCalled();
  });

  it('says nothing when there is no registration to change', () => {
    renderContainer();
    registerNativeHeaderScroll(null);
    expect(warn).not.toHaveBeenCalled();
  });

  it('changes nothing when the same views are registered again', () => {
    registerNativeHeaderScroll({ Host, Page });
    renderContainer();
    const mounted = host.querySelector('[data-kind="host"]');
    expect(mounted).not.toBeNull();

    registerNativeHeaderScroll({ Host, Page });
    expect(warn).not.toHaveBeenCalled();
    // The container still renders the host it mounted, not a new one.
    renderContainer();
    expect(host.querySelector('[data-kind="host"]')).toBe(mounted);
  });

  it('says nothing outside development', () => {
    runtime.__DEV__ = false;
    renderContainer();
    registerNativeHeaderScroll({ Host, Page });
    expect(warn).not.toHaveBeenCalled();
  });
});
