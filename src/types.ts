import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { NativeGesture, PanGesture } from 'react-native-gesture-handler';
import type {
  AnimatedRef,
  DerivedValue,
  SharedValue,
} from 'react-native-reanimated';

/** Metadata from {@link TabProps} supplied to a custom tab bar. */
export interface TabConfig {
  /** Unique tab identity. Changing the names or their order remounts the pager. */
  name: string;
  /** Optional tab-bar icon. The default bar supplies its tint through `color` and `tintColor`. */
  icon?: ReactNode;
  /** Visible and accessible label. With no label, the default bar shows `name` only when no icon is supplied; its accessible label always falls back to `name`. */
  label?: string;
  /**
   * Badge shown on this tab in the default tab bar. A string or number renders
   * as a count bubble; `true` renders a small dot, and `false` hides it. Custom tab bars receive it
   * on their `TabConfig` and can render it however they like.
   */
  badge?: string | number | boolean;
}

/** State and navigation supplied to {@link ContainerProps.renderTabBar}. */
export interface TabBarRenderProps {
  /** Tab metadata in page order. */
  tabs: TabConfig[];
  /** Active page's mirrored offset; negative values represent overscroll. */
  scrollY: SharedValue<number>;
  /** Tracked offsets for each page. Custom chrome should also account for
   * `scrollToTopOffset` during re-taps and negative `scrollY` during a stretched pull. */
  perPageScrollY: SharedValue<number>[];
  /** Active during same-tab scroll-to-top so header chrome can follow the
   * UI-thread driven target instead of waiting on native scroll events. */
  scrollToTopIndex?: SharedValue<number>;
  /** Animated offset to read while `scrollToTopIndex` matches the active page. */
  scrollToTopOffset?: SharedValue<number>;
  /** Number of pages. */
  tabCount: number;
  /** Collapsible header height, initially estimated and then measured. */
  headerHeight: SharedValue<number>;
  /** Selected target index; changes before a paging animation finishes. */
  activeIndex: SharedValue<number>;
  /** Fractional visual page position, clamped to the first and last pages. */
  pagerOffset: DerivedValue<number>;
  /** Width of one equal-width tab slot, measured by the default tab bar. */
  pillWidth: SharedValue<number>;
  /** Pinned header height, excluding `topInset`. */
  pinnedHeaderHeight: number;
  /**
   * Reserved tab bar height. Custom tab bars should fit this height. At the
   * bottom it is the room the lists leave for the bar, above `bottomInset`.
   */
  tabBarHeight: number;
  /** Where the container draws the bar: above the pages or over their bottom edge. */
  tabBarPosition: TabBarPosition;
  /** Reserved top inset. */
  topInset: number;
  /**
   * The device's bottom safe-area inset, which the lists also leave room for.
   * A bar at the bottom pads itself by it, or floats that far above the edge.
   */
  bottomInset: number;
  /** Minimum visible height of the collapsible header once chrome collapse finishes. */
  minHeaderHeight: number;
  /** Chrome behavior while the list is pulled below its start. */
  pullDownBehavior: PullDownBehavior;
  /**
   * Select a page, sliding to it or, with `animateTabPress={false}`, jumping
   * to it. Pressing the selected page scrolls it to its top when enabled.
   */
  onTabPress: (index: number) => void;
}

/**
 * Physical spring settings used by {@link ContainerProps.springConfig} after a
 * swipe. A spring that does not bounce, as the defaults do not, is the slowest
 * the settle will be; one that bounces is used as given.
 */
export interface SpringConfig {
  /** Spring damping. Defaults to 30. */
  damping?: number;
  /** Spring stiffness. Defaults to 200. */
  stiffness?: number;
  /** Spring mass. Defaults to 1. */
  mass?: number;
  /** Stop the spring at its target without overshooting. Defaults to true. */
  overshootClamping?: boolean;
}

/** Measurements supplied to {@link ContainerProps.renderHeader} and the pinned header. */
export interface HeaderRenderProps {
  /** Active page's scroll position; negative values represent overscroll. */
  scrollY: SharedValue<number>;
  /** Collapsible header height, initially estimated and then measured. */
  headerHeight: SharedValue<number>;
  /** Reserved top inset. Apply it as padding inside the pinned header if needed. */
  topInset: number;
  /** Pinned header height, excluding `topInset`. */
  pinnedHeaderHeight: number;
}

/** Pull-down chrome behavior selected by {@link ContainerProps.pullDownBehavior}. */
export type PullDownBehavior = 'stretch' | 'static';
/** Pager start exclusion configured by {@link ContainerProps.swipeGestureTopInset}. */
export type SwipeGestureTopInset = 'auto' | number;
/** Where the tab bar is drawn, selected by {@link ContainerProps.tabBarPosition}. */
export type TabBarPosition = 'top' | 'bottom';

/** A sideways swipe, as {@link ContainerProps.canSwipe} is asked about it. */
export interface SwipeAttempt {
  /** How far the touch has moved sideways: negative towards the next page, positive towards the one before. */
  translationX: number;
  /** Where on the screen, from its left edge, the touch came down. */
  startX: number;
}

/** Configuration for the coordinated header, tab bar, and tab pages. */
export interface ContainerProps {
  /** One or more Tabs.Tab elements. Changing tab names, count, or order resets pager and page state. */
  children: ReactNode;
  /** Collapsible header rendered above the tab bar. Its height is measured automatically. */
  renderHeader?: (props: HeaderRenderProps) => ReactNode;
  /** Fixed top header. Its content should include any desired padding for `topInset`. */
  renderPinnedHeader?: (props: HeaderRenderProps) => ReactNode;
  /**
   * Height of the pinned header, excluding the safe-area top inset (which is
   * added to the wrapper's height). Omit it to measure the rendered pinned
   * header, including its own top-inset padding, then subtract that inset.
   * An explicit height avoids the first-frame measurement adjustment.
   */
  pinnedHeaderHeight?: number;
  /**
   * Top inset reserved by the container. Defaults to the device safe-area
   * inset. Set to 0 to let chrome and content reach the status-bar/notch area,
   * or when an ancestor already handles that inset. Negative values clamp to 0;
   * non-finite values fall back to the device inset.
   */
  topInset?: number;
  /**
   * Minimum height of the collapsible header left visible after scrolling.
   * The tab bar stops below this strip instead of under the top inset alone.
   * Defaults to 0 (header may collapse fully). Clamped to the measured header height.
   */
  minHeaderHeight?: number;
  /**
   * Reserved tab bar height in layout units. Defaults to 56. With
   * `tabBarPosition="bottom"` it is the room every list leaves below its
   * content for the bar, on top of the bottom safe-area inset. For a bar
   * that floats, that is its height and how far above the inset it sits.
   */
  tabBarHeight?: number;
  /**
   * Where the tab bar is drawn. `'top'` (default) puts it under the header,
   * where it rides up as the header collapses. `'bottom'` draws it once over
   * the bottom edge of the container, above the pages, as bottom navigation:
   * nothing is reserved for it at the top, it stays put while the header
   * collapses, and every list, including those of a container nested in one
   * of the pages, leaves `tabBarHeight` below its content to scroll clear of
   * it. A swipe between pages cannot start in the strip kept for the bar:
   * `tabBarHeight` and the bottom safe-area inset, up from the bottom edge.
   * A container nested in one of the pages draws a bottom bar of its own
   * above this one.
   */
  tabBarPosition?: TabBarPosition;
  /** Tab to start on. Defaults to 0; rounded and clamped to the available pages. Read once at mount. */
  initialIndex?: number;
  /**
   * Controlled active tab: a new external value navigates to that tab.
   * Gestures and taps still move the pager directly and report via
   * `onIndexChange` — commit that value back to your state to keep the pair
   * in sync. An echoed report acknowledges navigation without restarting it
   * or undoing a newer swipe. Omit it (or pass `undefined`)
   * for uncontrolled behavior driven by `initialIndex`, gestures, and the
   * imperative ref.
   */
  index?: number;
  /** Reports the selected navigation target without waiting for animation
   * completion. Gesture notifications reach React asynchronously; obsolete
   * queued notifications may be coalesced during rapid navigation. */
  onIndexChange?: (index: number) => void;
  /**
   * Tapping the already-active tab scrolls its list back to the top (the X
   * behavior). Defaults to `true`; set `false` to make re-taps inert.
   */
  scrollToTopOnTabPress?: boolean;
  /**
   * Whether pressing a tab slides the pages to it. Defaults to `true`. Set
   * `false` to jump straight to the pressed tab, as bottom navigation usually
   * does. A tab bar that follows `pagerOffset`, as the default one does, jumps
   * with it. Swipes still slide, and pressing the active tab still scrolls it
   * to the top.
   */
  animateTabPress?: boolean;
  /**
   * Omit this prop for the default pill bar, or return null to hide it.
   * In a custom bar component, spread `useTabsContext().tabBarTapConfig`
   * into each button's `useTapGesture` options to keep taps responsive
   * during iOS momentum scrolling and let vertical drags scroll the list.
   * Set tabBarHeight to 0 to remove its reserved space. With
   * `tabBarPosition="bottom"` it is rendered in a slot pinned to the bottom
   * edge, where it can fill the width or float: `bottomInset` in its props is
   * the safe-area inset to keep clear of.
   */
  renderTabBar?: (props: TabBarRenderProps) => ReactNode;
  /** Style for the outer container. Give it a bounded width and height. */
  containerStyle?: StyleProp<ViewStyle>;
  /** Enable horizontal paging gestures. Defaults to true; tab presses and ref navigation still work when false. */
  swipeEnabled?: boolean;
  /** Allow vertical dragging on the collapsible header and tab bar. Defaults to true. */
  headerScrollEnabled?: boolean;
  /**
   * iOS only. Defaults to true. The header and tab bar are drawn once, above
   * the pages, and a drag that starts on them, including on a button in them,
   * scrolls the active list with the system's own scrolling: it flings,
   * bounces and pulls to refresh as a drag on the list does. A sideways swipe
   * on the pages still goes to the pager first. Whether one can start on the
   * header is set by `swipeGestureTopInset`.
   *
   * It needs the library's native views in the app's build: a development or
   * store build made after installing version 2.0.0 or later, by running
   * `pod install` and rebuilding or by making a new EAS build. Expo Go does
   * not have them. Without them, or with `nativeHeaderScroll={false}`, iOS
   * draws a copy of the header inside each tab's list instead. Setting it to
   * true in a build without them also warns once in development. Android and
   * web ignore this prop. Changing it while the container is on screen resets
   * the pager and its pages, as changing the tabs does.
   */
  nativeHeaderScroll?: boolean;
  /** Minimum horizontal travel before the direction rule can select paging. Defaults to 15 dp. */
  swipeActivationDistance?: number;
  /** Minimum vertical travel before a clearly vertical drag yields to scrolling. Defaults to 10 dp. */
  swipeFailDistance?: number;
  /**
   * Required dominance of one axis over the other. Defaults to 1.4; values
   * below 1 are clamped to 1. Ambiguous diagonals yield to scrolling after a
   * third more than the larger activation distance. Direction locks until
   * release.
   */
  swipeDirectionRatio?: number;
  /**
   * Top area where the horizontal pager pan should not activate. `'auto'`
   * (default) follows the currently visible pinned header, safe-area inset,
   * collapsible header, and the tab bar when it is at the top. A number
   * reserves a fixed area instead. Pass `0` to allow pager swipes from the
   * top of the page down.
   */
  swipeGestureTopInset?: SwipeGestureTopInset;
  /**
   * Width of the strip at the left edge where a pager swipe cannot start,
   * which leaves room for the system back gesture. Defaults to 20. Pass `0`
   * to let swipes start at the edge; negative values clamp to 0, and
   * non-finite values fall back to the default.
   */
  swipeEdgeMargin?: number;
  /**
   * A worklet that narrows which sideways swipes this pager takes. It is
   * asked once a touch is seen to be a sideways swipe: `translationX` is how
   * far the touch has moved sideways (negative towards the next page) and
   * `startX` where on the screen it came down. Return `false` to turn the
   * swipe down.
   *
   * Containers nested in each other's pages share swipes without it. A swipe
   * that starts on the inner pager is the inner pager's while it has a tab
   * that way. From its first tab going back, or its last tab going forward,
   * the swipe goes to the outer pager when that one, or a pager it sits in
   * in turn, has a page that way; when none has, the inner pager keeps it and
   * stretches past its end as a pager on its own does. A touch that came down
   * outside the inner pager, or one made while the outer pager is on its way
   * to another page, is the outer pager's. Only one of them moves for any one
   * touch.
   *
   * So `canSwipe` is for the swipes the rule would give this pager and it
   * should not have. Whatever an inner pager turns down goes to the outer
   * one: returning `false` for a swipe back that starts at the left edge of
   * the screen hands just those over. An outer pager is asked only about
   * swipes the pagers inside it have left to it.
   *
   * It is called on the UI thread, so it must be a worklet: start it with the
   * `'worklet'` directive. A plain function throws when the pager calls it on
   * iOS and Android. Keep it the same function between renders, defined
   * outside the component or wrapped in `useCallback`, because a new one sets
   * this pager's gesture up again, and that of every pager it sits in. It can
   * be asked more than once about one touch, and is also asked with a
   * `translationX` of 1 and -1, to learn whether a swipe either way from
   * `startX` would be this pager's, so it should have no side effects.
   */
  canSwipe?: (swipe: SwipeAttempt) => boolean;
  /**
   * Spring for the settle after a swipe is let go. Programmatic navigation
   * uses a timing animation.
   *
   * A spring that does not bounce, as the default does not, is the slowest the
   * settle will be. A slow release moves with it as given. A fast flick with
   * little of the way left replaces its stiffness, damping and mass with a
   * stiffer spring fitted to that release, so the page carries on at the
   * finger's speed and eases in instead of braking as it is let go. Either
   * way the settle ends as soon as the page is within a tenth of a point of
   * where it stops. A spring that bounces, with damping below
   * `2 * Math.sqrt(stiffness * mass)`, is used as given for every release.
   *
   * A page flicked back in from past the first or last page keeps three
   * tenths of the finger's speed, the share of the finger's movement it was
   * following there.
   */
  springConfig?: SpringConfig;
  /**
   * Minimum content height per page, so short or empty pages can still
   * scroll far enough to hold the fully-collapsed chrome. Defaults to the
   * measured container height plus the measured header height. Longer content
   * can scroll further. Per-list `minContentHeight` overrides it for one page.
   */
  minPageContentHeight?: number;
  /**
   * Optional first-frame estimate for the collapsible header height. The real
   * measured height still wins after layout, but this keeps list spacers from
   * starting at 0 and jumping on the first scroll.
   */
  estimatedHeaderHeight?: number;
  /**
   * Lazily mount tab pages as they are visited. Mounted tabs stay mounted so
   * scroll state is preserved when returning to a tab. Defaults to false.
   */
  lazy?: boolean;
  /**
   * Number of neighboring tabs to mount before they are visited when `lazy` is
   * enabled. Defaults to 1 so adjacent swipe targets are ready.
   */
  lazyPreloadDistance?: number;
  /**
   * How the page behaves on pull-down at the top.
   *
   * - `'stretch'` — the whole page rides down with the pull: the collapsible
   *   header and tab bar translate down while the pinned header stays put,
   *   revealing the refresh indicator near the top of the screen. On iOS
   *   this rides the native bounce with the native RefreshControl. Android
   *   has no native bounce, so the Container drives the pull itself: the
   *   native SwipeRefreshLayout is suppressed and a built-in indicator is
   *   shown instead — your `refreshControl` element's `refreshing` and
   *   `onRefresh` still drive it, no API change.
   * - `'static'` (default) — chrome stays put; the native RefreshControl
   *   appears between the header chrome and the list content on both
   *   platforms (`progressViewOffset` is injected automatically; pass your
   *   own to override). iOS stretch mode offsets its native indicator below
   *   the pinned header and top inset. Android stretch uses a built-in
   *   indicator and does not apply native indicator styling props.
   *
   * The web wrappers do not implement native pull-to-refresh gestures.
   */
  pullDownBehavior?: PullDownBehavior;
}

/** A named page declared as a child of the container; see {@link ContainerProps.children}. */
export interface TabProps extends TabConfig {
  /** Page content, normally one coordinated list wrapper. */
  children: ReactNode;
}

/** Imperative navigation exposed by the container's ref. */
export interface TabsRef {
  /** Move to a tab, animated by default. Indices round and clamp; non-finite values select 0. Reports through onIndexChange. */
  setIndex: (index: number, animated?: boolean) => void;
  /** Current selected target index, even while its animation is settling. */
  getIndex: () => number;
}

/**
 * One pager's pan, as the pagers in its pages know it: its handler tag, and
 * whether it is moving a swipe.
 */
export interface PagerPan {
  handlerTag: number;
  panning: DerivedValue<boolean>;
}

export interface InternalTabsContextValue {
  scrollY: SharedValue<number>;
  headerHeight: SharedValue<number>;
  activeIndex: SharedValue<number>;
  momentumActive: SharedValue<boolean>;
  pagerOffset: DerivedValue<number>;
  /** Where the pager is, in pages, without pagerOffset's clamp: below 0 or
   * above the last index while it is dragged or springing back past an end. */
  pagerPosition: DerivedValue<number>;
  /** True while the pager is moving a swipe. A pager in one of this pager's
   * pages takes no swipe of its own meanwhile. Only the pager writes it. */
  pagerPanning: DerivedValue<boolean>;
  pillWidth: SharedValue<number>;
  pinnedHeaderHeight: number;
  headerHeightValue: number;
  /** The height kept for the tab bar above the pages, which the lists' top
   * spacers include: 0 when the bar is drawn at the bottom. */
  tabBarHeight: number;
  topInset: number;
  minHeaderHeight: number;
  /** The room every list leaves below its content: the bottom safe-area
   * inset and `bottomBarsHeight`. */
  bottomInset: number;
  /** The room kept for tab bars drawn at the bottom: this container's, when
   * its bar is there, and that of every container it sits in a page of. */
  bottomBarsHeight: number;
  minPageContentHeight: number;
  listRefs: AnimatedRef<any>[];
  listMounted: SharedValue<boolean>[];
  listScrollMetrics: SharedValue<
    import('./utils/scrollMetrics').ListScrollMetrics
  >[];
  perPageScrollY: SharedValue<number>[];
  nativeScrollY: SharedValue<number>[];
  scrollToTopIndex: SharedValue<number>;
  scrollToTopOffset: SharedValue<number>;
  scrollHandlers: any[];
  /** Per-tab Native gestures wrapping each scroll view. They `requireToFail`
   * the pager pan so the list stays frozen during a horizontal page swipe. */
  listNativeGestures: any[];
  /** The Native gesture on the native host, set up as the lists' are. With
   * `nativeHeaderScroll` the host holds the active list's pan, and Gesture
   * Handler looks that pan up by this gesture. */
  hostNativeGesture: any;
  /** Native refresh controls wait for the same horizontal direction decision. */
  pagerPanGesture: any;
  /** This pager's pan, then that of every pager it sits in a page of, nearest
   * first. A pager in one of this pager's pages recognizes alongside each of
   * them and has its lists wait for each of them, by handler tag, and takes
   * no swipe of its own while one of them is moving one. */
  pagerPans: PagerPan[];
  /** How a pager in one of this pager's pages says which swipes it takes, so
   * this one leaves them alone. It hands over a worklet that answers for
   * itself and for the pagers in its own pages, and gets back the function
   * that takes the worklet out again. */
  registerNestedPager: (
    takesSwipe: (swipe: SwipeAttempt) => boolean
  ) => () => void;
  /** A worklet. Whether this pager is on page `index`, or on its way to it,
   * and every pager it sits in is likewise on the page that holds it. */
  headsToPage: (index: number) => boolean;
  /** A worklet. Whether this pager, or one it sits in a page of, swipes and
   * has a page for a swipe that has moved `translationX` sideways to go to. */
  canMoveToward: (translationX: number) => boolean;
  /** Vertical chrome scrolling and Android stretched pull. Tab-bar taps wait
   * for it to fail so a drag cannot also select a tab on release. */
  pullPanGesture: any;
  /** Spread into useTapGesture for buttons in a custom tab bar. */
  tabBarTapConfig: {
    requireToFail: PanGesture;
    simultaneousWith?: NativeGesture;
    maxDistance?: number;
  };
  pullDownBehavior: PullDownBehavior;
  usesCustomPullSV: SharedValue<boolean>;
  /**
   * True when the Container drives pull-to-refresh itself (Android `stretch`
   * mode): the native SwipeRefreshLayout is suppressed and the wrappers
   * report their RefreshControl's `refreshing`/`onRefresh` instead.
   */
  usesCustomPull: boolean;
  /** Wrappers report the active RefreshControl config for the custom pull. */
  reportRefreshConfig: (
    index: number,
    config: { refreshing: boolean; onRefresh?: () => void } | null
  ) => void;
}

export const TabSymbol = Symbol.for('collapsible-fluid-tabs/tab');

export interface TabComponent {
  (props: TabProps): null;
  $$typeofTab: typeof TabSymbol;
}
