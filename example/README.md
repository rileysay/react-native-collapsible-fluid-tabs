# Fluid Tabs playground

Start from the repository root:

```sh
corepack yarn install
corepack yarn example start --port 8082
```

## Run it on your phone

The web demo cannot show native scrolling, bounce, pull to refresh, or the one header on iOS. On a phone, the example needs a development build: Expo Go does not have the library's native views.

- **iPhone**, on a Mac with Xcode: `corepack yarn example ios --device`. Leave out `--device` for the simulator.
- **Android**, with the Android SDK: `corepack yarn example android --device`.
- **Without a Mac**, build with EAS under your own Expo account, as Expo's [development builds guide](https://docs.expo.dev/develop/development-builds/introduction/) describes. First remove `owner` and `extra.eas.projectId` from [app.json](./app.json); they point at the maintainer's Expo project.

Then start Metro as above and open the app.

Open the example in a development build, or press `w` for web. The playground uses Expo Router (`router.push('/x')`, `/instagram`, `/lab`, `/navigation`, `/nested`).

The home screen opens five demos:

| Demo              | Tabs                                         | List adapters                             |
| ----------------- | -------------------------------------------- | ----------------------------------------- |
| X                 | Posts, Replies, Media, Likes                 | LegendList in every tab                   |
| Instagram         | Posts, Reels, Tagged                         | LegendList in every tab                   |
| Lab               | FlatList, LegendList, ScrollView, FlashList  | The adapter named by each tab             |
| Bottom navigation | Home, Inbox, Library                         | FlatList, FlatList, ScrollView            |
| Nested tabs       | Home, Inbox, Profile (Posts, Replies, Media) | FlatList, FlatList, LegendList in Profile |

The social profiles are illustrative layouts with fictional content. Photos are bundled for offline testing; their sources are recorded in [assets/photos/README.md](./assets/photos/README.md). The Reels tab uses still previews, not video playback. Refresh simulates a request lasting 1.5 seconds.

Bottom navigation draws one container with `tabBarPosition="bottom"`. Its bar is `FloatingTabBar` in [src/FloatingTabBar.tsx](./src/FloatingTabBar.tsx), handed over through `renderTabBar`: a floating pill whose highlight follows `pagerOffset` as a page is swiped. The container's `tabBarHeight` is the room the bar takes up, so each list scrolls clear of it with no padding of its own. The screen's own bar, with the back button, sits above the container, which is given `topInset={0}`.

Nested tabs is the same screen with a profile as its last page: a second container, with a collapsing header and the default tab bar at the top. Neither container is given `canSwipe`. A swipe on the profile moves its tabs while there is one that way, and moves the bottom tabs from the first tab going back. The profile's lists leave room for the bottom bar as well.

On iOS the containers draw their header and tab bar once, above the pages, as the library does by default. That needs a development client built since the library's native views were added; an older one draws a copy of the header inside each tab's list instead. The X and Instagram profiles, the profile in Nested tabs, and the Lab pass `NATIVE_HEADER_SCROLL` from [src/nativeHeaderScroll.ts](./src/nativeHeaderScroll.ts) as `nativeHeaderScroll`. It is `true`, the default; set it to `false` to see the header drawn per tab in a new client too. The bottom navigation container passes no prop and takes the default: it has no header, and its bar at the bottom is drawn outside the native view. Android and web always draw the header once. The profiles keep Follow, notifications and About above the container, in `useProfileState`, so the header shows the same on every tab either way.

In the Lab, open **Controls** from the bottom toolbar to change the pinned header, collapsing header, top inset, header dragging, paging, direction ratio, and static/stretch refresh behavior. The panel also supports programmatic refresh, jumping to the first or last tab, and restoring defaults.

The Lab starts with a collapsing header and **Scroll behind notch** enabled. On web, **Pinned header** is on by default, including after **Reset to defaults**. The docs phone preview supplies a simulated top safe area, keeping the pinned toolbar below the status bar. Native starts with the pinned header off. With no pinned header and **Scroll behind notch** on, `topInset={0}` lets the initial safe-area padding scroll away with the header, and the tab bar can reach the cutout area; the bottom toolbar remains available. Turn **Scroll behind notch** off to restore the inset. Standalone web uses the browser's safe-area values, and native uses the device's insets.

The example uses React Native's built-in `Image`. Photos fill bounded frames so bundled image dimensions do not determine row layout. UI icons come from `reicon-react-native` (via `react-native-svg`), with archived Reicon X and Instagram brand SVGs on the home screen. The Fluid Tabs wordmark matches the documentation site. Web and the docs iframe pick these up from the JS bundle; iOS and Android need a development client that includes `react-native-svg`.

The docs site serves a static Expo web export of this app inside its phone frame. Source edits appear there after rebuilding the export and syncing it to the docs project; the embedded preview does not update automatically.
