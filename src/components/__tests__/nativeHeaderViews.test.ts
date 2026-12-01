import type * as NativeHeaderViews from '../nativeHeaderViews.ios';

// What the app says it was built with.
const mockHasViewManagerConfig = jest.fn<boolean, [string]>();
jest.mock('react-native', () => ({
  UIManager: {
    hasViewManagerConfig: (name: string) => mockHasViewManagerConfig(name),
  },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { createAnimatedComponent: (component: unknown) => component },
}));
// The specs are left to the app's codegen; only their names matter here.
jest.mock('../../specs/CollapsibleFluidTabsHostNativeComponent', () => ({
  __esModule: true,
  default: 'CollapsibleFluidTabsHost',
}));
jest.mock('../../specs/CollapsibleFluidTabsPageNativeComponent', () => ({
  __esModule: true,
  default: 'CollapsibleFluidTabsPage',
}));

/** The iOS views, as they are worked out when the app loads them. */
function load() {
  let views: typeof NativeHeaderViews | undefined;
  jest.isolateModules(() => {
    views = require('../nativeHeaderViews.ios');
  });
  return views!;
}

beforeEach(() => {
  mockHasViewManagerConfig.mockReset();
});

it('uses the views once the app has both', () => {
  mockHasViewManagerConfig.mockReturnValue(true);
  const views = load();
  expect(views.available).toBe(true);
  expect(views.Host).toBe('CollapsibleFluidTabsHost');
  expect(views.Page).toBe('CollapsibleFluidTabsPage');
  expect(mockHasViewManagerConfig.mock.calls).toEqual([
    ['CollapsibleFluidTabsHost'],
    ['CollapsibleFluidTabsPage'],
  ]);
});

it('does not when the app has only one of them, or neither', () => {
  for (const missing of [
    'CollapsibleFluidTabsHost',
    'CollapsibleFluidTabsPage',
  ]) {
    mockHasViewManagerConfig.mockImplementation((name) => name !== missing);
    expect(load().available).toBe(false);
  }
  mockHasViewManagerConfig.mockReturnValue(false);
  expect(load().available).toBe(false);
});

// As where the app has no registry of native components to ask.
it('does not when asking throws', () => {
  mockHasViewManagerConfig.mockImplementation(() => {
    throw new Error('No native component registry');
  });
  expect(load().available).toBe(false);
});
