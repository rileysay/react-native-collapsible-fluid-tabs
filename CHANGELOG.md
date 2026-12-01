# Changelog

## 2.0.0

One prop was removed, `momentumSwipeFailDistance`, which had been ignored since 1.5.0; nothing else was removed or renamed. What changes is which versions of its peers the library accepts, how the pager behaves under a finger, and, on iOS, that the header is drawn once instead of inside each list. The package now includes iOS native code for that, so iOS apps need a new build.

### New minimum versions

The peer requirements are now the versions Expo SDK 58 installs.

| Package | Was | Now |
| --- | --- | --- |
| `react-native` | 0.83.0 | 0.88.0 |
| `react` | 19.2.0 | 19.3.0 |
| `react-native-reanimated` | 4.4.0 | 4.7.1 |
| `react-native-worklets` | 0.9.1 | 0.13.0 |
| `react-native-gesture-handler` | 3.0.0 | 3.3.0 |

`react-native-safe-area-context` and the optional list packages keep their earlier minimums. Rebuild the native app after changing these packages.

### iOS native code

The package now includes iOS native code: two native views, in a pod that autolinking adds when pods are installed. After upgrading, make a new iOS build: run `pod install` and rebuild, run `npx expo run:ios`, or make a new build with EAS. Reloading the JavaScript bundle is not enough. Expo Go does not include the views. Android and web have no native code from the library.

### Behavior changes

These apply to every existing pager without a change to your code.

- **The page follows the finger.** Once a swipe takes hold, the page moves exactly as far as the finger moves on the screen, from wherever the page was. Another finger landing or lifting during the swipe does not move the page.
- **A settling page stops under a finger.** A page that is still settling stops where it is the moment a finger lands on it. If the touch turns out to be a tap, a scroll, or a swipe for another pager, the page goes on to the page it was heading for. A swipe that catches a moving page is judged by where the page is drawn when it is let go.
- **The settle spring is fitted to fast flicks.** A `springConfig` that does not bounce, as the default does not, is now the slowest the settle will be. A fast flick with little of the way left gets a stiffer spring fitted to that release. A spring that bounces is used as given.
- **Ambiguous diagonals go to scrolling sooner.** A drag that is neither clearly sideways nor clearly vertical is left to the list after a third more than the larger of `swipeActivationDistance` and `swipeFailDistance`: 20 points with the defaults, where it was 30. A touch on a list that is still gliding is left to the list after 4 points.
- **Nested containers share swipes by a built-in rule.** A container inside a page of another used to be left to whichever pager recognized the swipe first. The inner pager now takes a swipe while it has a tab that way, and hands it to the outer pager from its first or last tab.
- **A container shows itself on a page with no list.** A container that starts on a page holding plain content or another container no longer waits for a list that is not there.
- **iOS draws the header once.** In a build that includes the library's native views, the header and tab bar are drawn once, above the pages, instead of a copy inside each tab's list. A drag that starts anywhere on them, a button included, scrolls the active list with the system's own scrolling, flings and bounce. Buttons in the header still take taps, and a press is cancelled once a drag becomes a scroll. A sideways swipe on the pages still goes to the pager first, and `swipeGestureTopInset` still decides whether one can start on the header. Expo Go and builds made before upgrading fall back to the header inside each list, without a warning. Pass `nativeHeaderScroll={false}` to keep the header inside each list in every build. Android and web are unchanged.

### Removed

- `momentumSwipeFailDistance`, deprecated and ignored since 1.5.0. Direction recognition uses the same rules during momentum as at rest; tune it with `swipeDirectionRatio`, `swipeActivationDistance` and `swipeFailDistance`. Remove the prop where you still pass it.

### Added

- `tabBarPosition="bottom"` draws the tab bar once over the bottom edge of the container, as bottom navigation. Every list leaves `tabBarHeight` below its content to scroll clear of it. Custom tab bars receive `tabBarPosition` and `bottomInset`.
- `canSwipe`, a worklet that can turn a sideways swipe down for a pager, which leaves it to another one.
- `swipeEdgeMargin`, the width of the strip at the left edge where a pager swipe cannot start. The default is the earlier fixed 20 points.
- `minHeaderHeight`, the height of the collapsing header that stays visible above the tab bar once it has collapsed.
- `pagerPosition` and `pagerPanning` from `useTabsContext`.
- The `SwipeAttempt` and `TabBarPosition` types.
- `animateTabPress`, defaults to `true`. Set it to `false` and a tab press jumps straight to its page instead of sliding there, as bottom navigation usually does. Swipes still slide, and pressing the selected tab still scrolls it to the top.
- `nativeHeaderScroll`, iOS only, defaults to `true`. Set it to `false` to keep the header inside each list. Setting it to `true` in a build without the library's native views warns once in development that the app needs a new build. Android and web ignore it.
