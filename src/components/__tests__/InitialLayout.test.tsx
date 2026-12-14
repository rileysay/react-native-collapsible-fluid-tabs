/** @jest-environment jsdom */
/// <reference lib="dom" />

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { TabIndexContext } from '../../context';
import {
  HeaderSpacer,
  InitialLayoutContext,
  useInitialLayout,
} from '../InitialLayout';

type LayoutHandler = (event: {
  nativeEvent: { layout: { height: number } };
}) => void;
const mockSpacerLayouts: LayoutHandler[] = [];

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ onLayout }: { onLayout: LayoutHandler }) => {
      mockSpacerLayouts[0] = onLayout;
      return null;
    },
  },
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TOP_INSET = 40;
let layout: ReturnType<typeof useInitialLayout>;

/** A container with nothing above its lists but the top inset. */
function Harness({
  listOnPage,
  initialIndex,
}: {
  listOnPage: number | null;
  initialIndex: number;
}) {
  layout = useInitialLayout({
    hasHeader: false,
    hasPinnedHeader: false,
    topInset: TOP_INSET,
    tabBarHeight: 0,
    initialIndex,
  });
  return (
    <InitialLayoutContext.Provider value={layout.spacers}>
      {listOnPage === null ? null : (
        <TabIndexContext.Provider value={listOnPage}>
          <HeaderSpacer style={null} />
        </TabIndexContext.Provider>
      )}
    </InitialLayoutContext.Provider>
  );
}

let root: Root;
let host: HTMLDivElement;

function render(listOnPage: number | null, initialIndex = 0) {
  act(() =>
    root.render(<Harness listOnPage={listOnPage} initialIndex={initialIndex} />)
  );
}
function measureContainer() {
  act(() => layout.recordViewport(390, 800));
}
function frames(count: number) {
  for (let frame = 0; frame < count; frame++) {
    act(() => jest.advanceTimersToNextTimer());
  }
}
function layOutSpacer(height: number) {
  act(() => mockSpacerLayouts[0]!({ nativeEvent: { layout: { height } } }));
}

beforeEach(() => {
  jest.useFakeTimers();
  mockSpacerLayouts.length = 0;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  jest.useRealTimers();
});

describe('useInitialLayout', () => {
  it('waits for the starting page list to be laid out under the chrome', () => {
    render(0);
    measureContainer();
    frames(3);
    expect(layout.ready).toBe(false);

    // Laid out, but not yet with room for the chrome above it.
    layOutSpacer(0);
    expect(layout.ready).toBe(false);

    layOutSpacer(TOP_INSET);
    expect(layout.ready).toBe(true);
  });

  it('shows a starting page that has no list of its own', () => {
    render(null);
    measureContainer();
    expect(layout.ready).toBe(false);

    frames(2);
    expect(layout.ready).toBe(true);
  });

  it('does not wait for a list on another page', () => {
    render(1);
    measureContainer();
    frames(2);
    expect(layout.ready).toBe(true);
  });

  it('waits for a list that mounts a frame after the container is measured', () => {
    render(null);
    measureContainer();
    frames(1);
    render(0);
    frames(3);
    expect(layout.ready).toBe(false);

    layOutSpacer(TOP_INSET);
    expect(layout.ready).toBe(true);
  });

  it('waits for a newly selected lazy list if the page changes before reveal', () => {
    render(0);
    measureContainer();
    frames(3);
    expect(layout.ready).toBe(false);

    render(1, 1);
    frames(2);
    expect(layout.ready).toBe(false);
    layOutSpacer(TOP_INSET);
    expect(layout.ready).toBe(true);
  });

  it('stays shown once it has been shown', () => {
    render(null);
    measureContainer();
    frames(2);
    render(0);
    frames(2);
    expect(layout.ready).toBe(true);
  });
});
