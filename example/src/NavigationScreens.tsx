import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Home from 'reicon-react-native/icons/Home';
import Inbox from 'reicon-react-native/icons/Inbox';
import Library from 'reicon-react-native/icons/Library';
import User from 'reicon-react-native/icons/User';
import {
  Tabs,
  type SwipeAttempt,
  type TabBarRenderProps,
} from 'react-native-collapsible-fluid-tabs';
import { BackButton, colors } from './components';
import {
  GALLERY,
  MESSAGES,
  PHOTOS,
  POSTS,
  REPLIES,
  UNREAD_MESSAGES,
  keyById,
  photoItemType,
  postItemType,
  type Message,
  type Photo,
} from './demo';
import { FloatingTabBar, useFloatingTabBarHeight } from './FloatingTabBar';
import { NATIVE_HEADER_SCROLL } from './nativeHeaderScroll';
import {
  PhotoTile,
  ProfileHeader,
  renderPost,
  renderReply,
  useProfileState,
} from './ProfileScreens';

const renderTabBar = (props: TabBarRenderProps) => (
  <FloatingTabBar {...props} />
);

const FeedCard = memo(function FeedCardInner({ item }: { item: Photo }) {
  return (
    <View style={s.card}>
      <View style={[s.cardPhoto, { backgroundColor: item.color }]}>
        <Image
          source={item.source}
          style={s.fill}
          accessibilityLabel={item.title}
        />
      </View>
      <Text style={s.cardTitle}>{item.title}</Text>
      <Text style={s.cardCaption}>{item.caption}</Text>
    </View>
  );
});
const renderFeedCard = ({ item }: { item: Photo }) => <FeedCard item={item} />;

const MessageRow = memo(function MessageRowInner({ item }: { item: Message }) {
  return (
    <View
      style={s.message}
      accessible
      accessibilityLabel={`${item.unread ? 'Unread, ' : ''}${item.from}, ${item.time}. ${item.text}`}
    >
      <Image source={item.photo.source} style={s.messagePhoto} />
      <View style={s.messageBody}>
        <View style={s.messageByline}>
          <Text
            style={[s.messageFrom, item.unread && s.messageUnread]}
            numberOfLines={1}
          >
            {item.from}
          </Text>
          <Text style={s.messageTime}>{item.time}</Text>
        </View>
        <Text style={s.messageText} numberOfLines={2}>
          {item.text}
        </Text>
      </View>
      {item.unread ? <View style={s.unreadDot} /> : null}
    </View>
  );
});
const renderMessage = ({ item }: { item: Message }) => (
  <MessageRow item={item} />
);

function Albums() {
  return (
    <View style={s.albums}>
      {PHOTOS.map((photo, i) => (
        <View key={photo.id} style={s.album}>
          <View style={[s.albumCover, { backgroundColor: photo.color }]}>
            <Image
              source={photo.source}
              style={s.fill}
              accessibilityLabel={photo.title}
            />
          </View>
          <Text style={s.albumTitle} numberOfLines={1}>
            {photo.title}
          </Text>
          <Text style={s.albumCount}>{12 + i * 7} photos</Text>
        </View>
      ))}
    </View>
  );
}

const renderTile = ({ item }: { item: Photo }) => <PhotoTile item={item} />;

// A swipe back that starts this close to the left edge of the screen goes to
// the bottom tabs, whichever profile tab is showing.
const EDGE = 32;
// Swipes may start at the very edge, except on Android, which keeps its edge
// for the system back gesture.
const SWIPE_EDGE_MARGIN = Platform.OS === 'android' ? undefined : 0;

// A second container, in a page of the first. The two share swipes without
// being told how: a swipe here moves these tabs while there is one that way,
// and from the first tab going back it moves the bottom tabs instead. The
// lists leave room for the bottom bar too, although it belongs to the outer
// one.
function Profile({ screenLeft }: { screenLeft: SharedValue<number> }) {
  // The one thing added to that: whatever this turns down goes to the bottom
  // tabs. startX is measured from the left edge of the window, which the
  // screen is not at in the web preview's frame.
  const awayFromLeftEdge = useCallback(
    ({ translationX, startX }: SwipeAttempt) => {
      'worklet';
      return !(translationX > 0 && startX - screenLeft.value < EDGE);
    },
    [screenLeft]
  );
  // Kept here, above the container, so every copy of the header agrees.
  const profile = useProfileState();
  const renderHeader = useCallback(
    () => <ProfileHeader variant="x" state={profile} />,
    [profile]
  );
  return (
    <Tabs.Container
      nativeHeaderScroll={NATIVE_HEADER_SCROLL}
      // The bar above the pages already keeps clear of the status bar.
      topInset={0}
      canSwipe={awayFromLeftEdge}
      swipeEdgeMargin={SWIPE_EDGE_MARGIN}
      renderHeader={renderHeader}
      estimatedHeaderHeight={355}
      containerStyle={s.container}
    >
      <Tabs.Tab name="posts" label="Posts">
        <Tabs.LegendList
          data={POSTS}
          renderItem={renderPost}
          keyExtractor={keyById}
          recycleItems
          getItemType={postItemType}
        />
      </Tabs.Tab>
      <Tabs.Tab name="replies" label="Replies">
        <Tabs.LegendList
          data={REPLIES}
          renderItem={renderReply}
          keyExtractor={keyById}
          recycleItems
          getItemType={postItemType}
        />
      </Tabs.Tab>
      <Tabs.Tab name="media" label="Media">
        <Tabs.LegendList
          data={GALLERY}
          renderItem={renderTile}
          keyExtractor={keyById}
          numColumns={3}
          recycleItems
          getItemType={photoItemType}
        />
      </Tabs.Tab>
    </Tabs.Container>
  );
}

export function NavigationScreen({
  nested = false,
  onBack,
}: {
  nested?: boolean;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const floatingTabBarHeight = useFloatingTabBarHeight();
  const [index, setIndex] = useState(0);
  const title = ['Home', 'Inbox', nested ? 'Profile' : 'Library'][index];
  // Where the screen's left edge is in the window, for the profile's edge
  // swipe. It is 0 on a phone and moves with the window in the web preview.
  const screen = useRef<ComponentRef<typeof View>>(null);
  const screenLeft = useSharedValue(0);
  const { width: windowWidth } = useWindowDimensions();
  const measureScreenLeft = useCallback(() => {
    screen.current?.measureInWindow((left) => {
      screenLeft.value = left;
    });
  }, [screenLeft]);
  useEffect(measureScreenLeft, [measureScreenLeft, windowWidth]);
  return (
    <View ref={screen} style={s.screen} onLayout={measureScreenLeft}>
      <View style={[s.topBar, { paddingTop: insets.top }]}>
        <View style={s.topRow}>
          <BackButton onPress={onBack} />
          <Text accessibilityRole="header" style={s.title}>
            {title}
          </Text>
        </View>
      </View>
      <Tabs.Container
        // The bar above the container already keeps clear of the status bar.
        topInset={0}
        tabBarPosition="bottom"
        // Bottom tabs jump to the pressed tab, as app tab bars do. Swipes still slide.
        animateTabPress={false}
        tabBarHeight={floatingTabBarHeight}
        renderTabBar={renderTabBar}
        // Matches the profile's, so its edge swipes can start at the edge.
        swipeEdgeMargin={nested ? SWIPE_EDGE_MARGIN : undefined}
        onIndexChange={setIndex}
        containerStyle={s.container}
      >
        <Tabs.Tab name="home" label="Home" icon={<Home />}>
          <Tabs.FlatList
            data={GALLERY}
            renderItem={renderFeedCard}
            keyExtractor={keyById}
          />
        </Tabs.Tab>
        <Tabs.Tab
          name="inbox"
          label="Inbox"
          icon={<Inbox />}
          badge={UNREAD_MESSAGES}
        >
          <Tabs.FlatList
            data={MESSAGES}
            renderItem={renderMessage}
            keyExtractor={keyById}
          />
        </Tabs.Tab>
        {nested ? (
          <Tabs.Tab name="profile" label="Profile" icon={<User />}>
            <Profile screenLeft={screenLeft} />
          </Tabs.Tab>
        ) : (
          <Tabs.Tab name="library" label="Library" icon={<Library />}>
            <Tabs.ScrollView>
              <Albums />
            </Tabs.ScrollView>
          </Tabs.Tab>
        )}
      </Tabs.Container>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  container: { backgroundColor: '#fff' },
  topBar: { backgroundColor: '#fff' },
  topRow: {
    height: 56,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    flex: 1,
    fontSize: 19,
    letterSpacing: -0.4,
    fontWeight: '800',
    color: colors.ink,
  },
  fill: { width: '100%', height: '100%' },
  card: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 16 },
  cardPhoto: {
    width: '100%',
    aspectRatio: 1.35,
    borderRadius: 18,
    overflow: 'hidden',
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
    marginTop: 12,
  },
  cardCaption: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    marginTop: 3,
  },
  message: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#dce2de',
  },
  messagePhoto: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#b4c9c6',
  },
  messageBody: { flex: 1, minWidth: 0 },
  messageByline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  messageFrom: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.ink },
  messageUnread: { fontWeight: '800' },
  messageTime: { fontSize: 12, color: '#718079' },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    marginTop: 2,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#c46269',
  },
  albums: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
    paddingTop: 6,
  },
  album: { width: '50%', paddingHorizontal: 8, paddingBottom: 20 },
  albumCover: {
    width: '100%',
    aspectRatio: 0.8,
    borderRadius: 18,
    overflow: 'hidden',
  },
  albumTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    marginTop: 10,
  },
  albumCount: { fontSize: 12, color: colors.muted, marginTop: 2 },
});
