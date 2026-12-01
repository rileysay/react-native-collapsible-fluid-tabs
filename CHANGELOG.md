# Changelog

## 2.0.0

No prop or export was removed or renamed, so existing screens compile as they are. What changes is which versions of its peers the library accepts, and how the pager behaves under a finger.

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

### Behavior changes

These apply to every existing pager without a change to your code.

- **The page follows the finger.** Once a swipe takes hold, the page moves exactly as far as the finger moves on the screen, from wherever the page was. Another finger landing or lifting during the swipe does not move the page.
- **A settling page stops under a finger.** A page that is still settling stops where it is the moment a finger lands on it. If the touch turns out to be a tap, a scroll, or a swipe for another pager, the page goes on to the page it was heading for. A swipe that catches a moving page is judged by where the page is drawn when it is let go.
- **The settle spring is fitted to fast flicks.** A `springConfig` that does not bounce, as the default does not, is now the slowest the settle will be. A fast flick with little of the way left gets a stiffer spring fitted to that release. A spring that bounces is used as given.
- **Ambiguous diagonals go to scrolling sooner.** A drag that is neither clearly sideways nor clearly vertical is left to the list after a third more than the larger of `swipeActivationDistance` and `swipeFailDistance`: 20 points with the defaults, where it was 30. A touch on a list that is still gliding is left to the list after 4 points.
- **Nested containers share swipes by a built-in rule.** A container inside a page of another used to be left to whichever pager recognized the swipe first. The inner pager now takes a swipe while it has a tab that way, and hands it to the outer pager from its first or last tab.
- **A container shows itself on a page with no list.** A container that starts on a page holding plain content or another container no longer waits for a list that is not there.

### Added

- `tabBarPosition="bottom"` draws the tab bar once over the bottom edge of the container, as bottom navigation. Every list leaves `tabBarHeight` below its content to scroll clear of it. Custom tab bars receive `tabBarPosition` and `bottomInset`.
- `canSwipe`, a worklet that can turn a sideways swipe down for a pager, which leaves it to another one.
- `swipeEdgeMargin`, the width of the strip at the left edge where a pager swipe cannot start. The default is the earlier fixed 20 points.
- `minHeaderHeight`, the height of the collapsing header that stays visible above the tab bar once it has collapsed.
- `pagerPosition` and `pagerPanning` from `useTabsContext`.
- The `SwipeAttempt` and `TabBarPosition` types.
- `nativeHeaderScroll`, iOS only and off by default. It draws the header and tab bar once, above the pages, instead of inside each list, and a drag that starts on them, a button included, scrolls the active list with the system's own scrolling. It uses two iOS native views that now come with the library, so an iOS app needs a new build, with pods installed, to use it. Without them, as in Expo Go, and on Android and web, the header is drawn as before.
