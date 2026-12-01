import { memo, useCallback, useMemo, useState, type ReactNode } from 'react';
import { Image, Modal, StatusBar, StyleSheet, Text, View } from 'react-native';
import {
  GestureHandlerRootView,
  RefreshControl,
  Touchable,
} from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ArrowLeft from 'reicon-react-native/icons/ArrowLeft';
import Bell from 'reicon-react-native/icons/Bell';
import Calendar from 'reicon-react-native/icons/Calendar';
import ChartBar from 'reicon-react-native/icons/ChartBar';
import Heart from 'reicon-react-native/icons/Heart';
import Location from 'reicon-react-native/icons/Location';
import MessageCircle from 'reicon-react-native/icons/MessageCircle';
import MoreH from 'reicon-react-native/icons/MoreH';
import Play from 'reicon-react-native/icons/Play';
import Repeat from 'reicon-react-native/icons/Repeat';
import Search from 'reicon-react-native/icons/Search';
import Sun from 'reicon-react-native/icons/Sun';
import Upload from 'reicon-react-native/icons/Upload';
import Verified from 'reicon-react-native/icons/Verified';
import X from 'reicon-react-native/icons/X';
import {
  Tabs,
  type HeaderRenderProps,
  type TabBarRenderProps,
} from 'react-native-collapsible-fluid-tabs';
import {
  Avatar,
  BackButton,
  Button,
  ProfileTabBar,
  colors,
} from './components';
import { DemoTabsContainer } from './DemoTabsContainer';
import { NATIVE_HEADER_SCROLL } from './nativeHeaderScroll';
import {
  GALLERY,
  LIKED_POSTS,
  PHOTOS,
  POSTS,
  REPLIES,
  TAGGED_PHOTOS,
  keyById,
  photoItemType,
  postItemType,
  useDemoRefresh,
  type Photo,
  type Post,
} from './demo';

const PostCard = memo(function PostCardInner({
  item,
  reply = false,
}: {
  item: Post;
  reply?: boolean;
}) {
  return (
    <View style={s.post}>
      <Avatar size={42} />
      <View style={s.postBody}>
        <View style={s.postByline}>
          <Text style={s.postName}>Rowan Miles</Text>
          <Text style={s.postMeta} numberOfLines={1}>
            @rowanmiles · {item.time}
          </Text>
        </View>
        {reply ? (
          <Text style={s.replyTo}>
            Replying to <Text style={s.blue}>@thegreatoutdoors</Text>
          </Text>
        ) : null}
        <Text style={s.postText}>{item.text}</Text>
        {item.photo ? (
          <View style={[s.postPhoto, { backgroundColor: item.photo.color }]}>
            <Image
              source={item.photo.source}
              accessibilityLabel={item.photo.title}
              style={s.fill}
            />
          </View>
        ) : null}
        <View
          style={s.postCounts}
          accessible
          accessibilityLabel={`${item.likes} likes, 12 replies, 24 reposts, 2.4K views`}
        >
          <View style={s.postCountItem}>
            <MessageCircle
              size={16}
              color="#718079"
              accessible={false}
              aria-hidden
            />
            <Text style={s.postCount}>12</Text>
          </View>
          <View style={s.postCountItem}>
            <Repeat size={16} color="#718079" accessible={false} aria-hidden />
            <Text style={s.postCount}>24</Text>
          </View>
          <View style={s.postCountItem}>
            <Heart size={16} color="#718079" accessible={false} aria-hidden />
            <Text style={s.postCount}>{item.likes}</Text>
          </View>
          <View style={s.postCountItem}>
            <ChartBar
              size={16}
              color="#718079"
              accessible={false}
              aria-hidden
            />
            <Text style={s.postCount}>2.4K</Text>
          </View>
        </View>
      </View>
    </View>
  );
});
export const renderPost = ({ item }: { item: Post }) => (
  <PostCard item={item} />
);
export const renderReply = ({ item }: { item: Post }) => (
  <PostCard item={item} reply />
);

export const PhotoTile = memo(function PhotoTileInner({
  item,
  onOpen,
  reels = false,
}: {
  item: Photo;
  onOpen?: (photo: Photo) => void;
  reels?: boolean;
}) {
  const photo = (
    <View
      style={[s.tile, reels && s.reelTile, { backgroundColor: item.color }]}
    >
      <Image
        source={item.source}
        style={s.fill}
        accessibilityLabel={item.title}
      />
      {reels ? (
        <View style={s.reelCaption}>
          <View style={s.reelTitle}>
            <Play size={15} color="#fff" accessible={false} aria-hidden />
            <Text style={s.reelPlay}>{item.title}</Text>
          </View>
          <Text style={s.reelViews}>12.4K views · photo preview</Text>
        </View>
      ) : null}
    </View>
  );
  return onOpen ? (
    <Touchable
      onPress={() => onOpen(item)}
      activeOpacity={0.85}
      style={s.tileTouch}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`Open ${item.title}`}
    >
      {photo}
    </Touchable>
  ) : (
    photo
  );
});

// The X profile has no bar of its own at the top. Its banner runs up under the
// status bar, and the buttons float over it in a bar this tall below the
// status bar.
const X_BAR = 52;
/** How much of the banner shows below that bar before anything has scrolled. */
const X_BANNER = 64;
const X_AVATAR = 86;
/** How far the avatar reaches up over the banner. */
const X_AVATAR_OVERLAP = 36;
const X_COVER = PHOTOS[2]!.source;
/** How blurred the banner gets, and how far a scroll takes it there. */
const X_BLUR = 14;
const X_BLUR_OVER = X_BANNER + 40;
const noop = () => {};

/**
 * The banner. Under the floating bar it does not scroll away with the rest of
 * the header. It stays where it is while the profile slides up over it, until
 * only the strip under the bar is left, and it blurs as that happens. From
 * there the bar draws that same strip itself. Nothing is blurred live: a
 * blurred copy fades in over the sharp one.
 */
function XBanner({
  bleed,
  scrollY,
}: {
  bleed: number;
  scrollY?: SharedValue<number>;
}) {
  const held = bleed > 0 && scrollY;
  const stay = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: held ? Math.max(0, Math.min(X_BANNER, scrollY.value)) : 0,
      },
    ],
  }));
  const blur = useAnimatedStyle(() => ({
    opacity: held
      ? interpolate(scrollY.value, [0, X_BLUR_OVER], [0, 1], 'clamp')
      : 0,
  }));
  return (
    <Animated.View
      style={[
        s.cover,
        bleed > 0 && { height: bleed + X_BANNER, marginTop: -bleed },
        stay,
      ]}
    >
      <Image
        source={X_COVER}
        accessibilityLabel="Mountain lake profile cover"
        style={s.fill}
      />
      <Animated.Image
        source={X_COVER}
        blurRadius={X_BLUR}
        style={[s.xBlurred, blur]}
      />
    </Animated.View>
  );
}

/** A round button that floats over the banner. */
function FloatingButton({
  label,
  onPress = noop,
  children,
}: {
  label: string;
  onPress?: () => void;
  children: ReactNode;
}) {
  return (
    <Button label={label} onPress={onPress} style={s.floating}>
      {children}
    </Button>
  );
}

/**
 * The avatar shrinks towards its bottom left corner as the banner scrolls
 * away, so that it has let go of the banner by the time the banner's last
 * strip stops under the floating buttons.
 */
function XAvatar({ scrollY }: { scrollY?: SharedValue<number> }) {
  const shrink = useAnimatedStyle(() => ({
    transform: [
      {
        scale: scrollY
          ? interpolate(
              scrollY.value,
              [0, X_BANNER],
              [1, (X_AVATAR - X_AVATAR_OVERLAP) / X_AVATAR],
              'clamp'
            )
          : 1,
      },
    ],
  }));
  return (
    <Animated.View style={[s.xAvatar, shrink]}>
      <Avatar size={X_AVATAR} />
    </Animated.View>
  );
}

/**
 * The floating buttons, pinned over the top of the screen. Once the profile
 * has slid up to this bar's bottom edge, the bar draws the strip of banner
 * that is under it, and the profile goes on up behind that. It is the same
 * part of the picture the banner was showing there, so nothing changes but
 * the blur, and the name fades in.
 */
function XTopBar({
  scrollY,
  onBack,
}: {
  scrollY: SharedValue<number>;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const height = insets.top + X_BAR;
  const strip = useAnimatedStyle(() => ({
    opacity: scrollY.value >= X_BANNER ? 1 : 0,
  }));
  const blur = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, X_BLUR_OVER], [0, 1], 'clamp'),
  }));
  // The name comes in as the one in the header goes under the bar.
  const title = useAnimatedStyle(() => {
    const shown = interpolate(scrollY.value, [124, 160], [0, 1], 'clamp');
    return { opacity: shown, transform: [{ translateY: (1 - shown) * 8 }] };
  });
  return (
    <View style={{ height }} pointerEvents="box-none">
      <Animated.View pointerEvents="none" style={[s.xStrip, strip]}>
        <Image
          source={X_COVER}
          style={[s.xStripCover, { height: height + X_BANNER }]}
        />
        <Animated.Image
          source={X_COVER}
          blurRadius={X_BLUR}
          style={[s.xStripCover, { height: height + X_BANNER }, blur]}
        />
      </Animated.View>
      <View
        style={[s.xBarRow, { marginTop: insets.top }]}
        pointerEvents="box-none"
      >
        <FloatingButton label="Back to examples" onPress={onBack}>
          <ArrowLeft size={20} color="#fff" accessible={false} aria-hidden />
        </FloatingButton>
        <Animated.View style={[s.xBarTitle, title]} pointerEvents="none">
          <Text style={s.xBarName} numberOfLines={1}>
            Rowan Miles
          </Text>
          <Text style={s.xBarPosts}>128 posts</Text>
        </Animated.View>
        <FloatingButton label="More">
          <MoreH size={20} color="#fff" accessible={false} aria-hidden />
        </FloatingButton>
        <FloatingButton label="Search">
          <Search size={20} color="#fff" accessible={false} aria-hidden />
        </FloatingButton>
      </View>
    </View>
  );
}

/** What a visitor has set on the profile, and how to change it. */
export type ProfileState = {
  following: boolean;
  notified: boolean;
  about: boolean;
  toggleFollowing: () => void;
  toggleNotified: () => void;
  toggleAbout: () => void;
};

/**
 * Keeps the profile's Follow, notify and About state for a screen. The screen
 * holds it, above the container, and hands it to the header: on iOS, with
 * nativeHeaderScroll set to false or a build without the library's native
 * views, every tab draws its own copy of the header, and state kept inside
 * the header would differ from one tab to the next.
 */
export function useProfileState(): ProfileState {
  const [following, setFollowing] = useState(false);
  const [notified, setNotified] = useState(false);
  const [about, setAbout] = useState(false);
  return useMemo(
    () => ({
      following,
      notified,
      about,
      toggleFollowing: () => setFollowing((value) => !value),
      toggleNotified: () => setNotified((value) => !value),
      toggleAbout: () => setAbout((value) => !value),
    }),
    [following, notified, about]
  );
}

export function ProfileHeader({
  variant,
  state,
  onOpen,
  bleed = 0,
  scrollY,
}: {
  variant: 'x' | 'instagram';
  /** Follow, notify and About, kept by the screen (see useProfileState). */
  state: ProfileState;
  onOpen?: (photo: Photo) => void;
  /**
   * How far the X banner runs up past the top of the header, under a bar
   * pinned above it. With none, the banner is an ordinary strip.
   */
  bleed?: number;
  /** The active list's scroll position, which the X avatar shrinks by. */
  scrollY?: SharedValue<number>;
}) {
  const {
    following,
    notified,
    about,
    toggleFollowing,
    toggleNotified,
    toggleAbout,
  } = state;
  const isX = variant === 'x';
  return (
    <View style={s.header}>
      {isX ? (
        <>
          <XBanner bleed={bleed} scrollY={scrollY} />
          {/* Painted after the banner, so it slides up over it. */}
          <View style={s.xBody}>
            <View style={s.xProfileTop}>
              <XAvatar scrollY={bleed > 0 ? scrollY : undefined} />
              <View style={s.xActions}>
                <Button
                  label={notified ? 'Turn off notifications' : 'Notify me'}
                  onPress={toggleNotified}
                  selected={notified}
                  style={s.xAction}
                >
                  <Bell
                    size={20}
                    color={colors.ink}
                    weight={notified ? 'Filled' : 'Outline'}
                    accessible={false}
                    aria-hidden
                  />
                </Button>
                <Button label="Share profile" onPress={noop} style={s.xAction}>
                  <Upload
                    size={20}
                    color={colors.ink}
                    accessible={false}
                    aria-hidden
                  />
                </Button>
              </View>
            </View>
            <View style={s.xBio}>
              <View style={s.profileNameRow}>
                <Text
                  style={s.profileName}
                  accessibilityLabel="Rowan Miles, verified"
                >
                  Rowan Miles
                </Text>
                <Verified
                  size={20}
                  color="#1d9bf0"
                  weight="Filled"
                  accessible={false}
                  aria-hidden
                />
              </View>
              <Text style={s.handle}>@rowanmiles</Text>
              <Text style={s.bio}>
                Taking the long way home.{'\n'}Photos, field notes, and a little
                fresh air.
              </Text>
              <View style={s.profileDetails}>
                <View style={s.profileDetail}>
                  <Location
                    size={14}
                    color={colors.muted}
                    accessible={false}
                    aria-hidden
                  />
                  <Text style={s.location}>Brisbane, Australia</Text>
                </View>
                <View style={s.profileDetail}>
                  <Calendar
                    size={14}
                    color={colors.muted}
                    accessible={false}
                    aria-hidden
                  />
                  <Text style={s.location}>Joined March 2018</Text>
                </View>
              </View>
              <View style={s.xStats}>
                <Text style={s.statText}>
                  <Text style={s.bold}>284</Text> Following
                </Text>
                <Text style={s.statText}>
                  <Text style={s.bold}>12.8K</Text> Followers
                </Text>
              </View>
              <View style={s.xButtons}>
                <Button onPress={noop} style={[s.xButton, s.xOutline]}>
                  Message
                </Button>
                <Button
                  onPress={toggleFollowing}
                  selected={following}
                  dark={!following}
                  style={s.xButton}
                >
                  {following ? 'Following' : 'Follow'}
                </Button>
              </View>
            </View>
          </View>
        </>
      ) : (
        <View style={s.instagramBio}>
          <View style={s.igProfileTop}>
            <Avatar size={88} ring />
            <View style={s.igStats}>
              {[
                ['128', 'posts'],
                ['12.8K', 'followers'],
                ['284', 'following'],
              ].map(([value, label]) => (
                <View key={label} style={s.igStat}>
                  <Text style={s.igStatValue}>{value}</Text>
                  <Text style={s.igStatLabel}>{label}</Text>
                </View>
              ))}
            </View>
          </View>
          <Text style={s.igName}>Rowan Miles</Text>
          <Text style={s.creator}>Photographer</Text>
          <View style={s.igBio}>
            <Text style={s.igBioText}>Taking the long way home.</Text>
            <View style={s.igBioLine}>
              <Text style={s.igBioText}>A visual diary of the in-between.</Text>
              <Sun
                size={14}
                color={colors.ink}
                accessible={false}
                aria-hidden
              />
            </View>
          </View>
          <Text style={s.igLocation}>Brisbane, Australia</Text>
          <View style={s.igButtons}>
            <Button
              style={s.igButton}
              dark={!following}
              selected={following}
              onPress={toggleFollowing}
            >
              {following ? 'Following' : 'Follow'}
            </Button>
            <Button style={s.igButton} selected={about} onPress={toggleAbout}>
              {about ? 'Close bio' : 'About'}
            </Button>
          </View>
          {about ? (
            <Text style={s.aboutBio}>
              A fictional profile for exploring Fluid Tabs. The photos are
              bundled, so you can take this demo offline.
            </Text>
          ) : null}
          <View style={s.stories}>
            {PHOTOS.slice(0, 4).map((photo, i) => (
              <Touchable
                key={photo.id}
                accessible
                accessibilityRole="button"
                accessibilityLabel={`Open ${photo.title} highlight`}
                onPress={() => onOpen?.(photo)}
                activeOpacity={0.75}
                style={s.story}
              >
                <View style={s.storyPhotoRing}>
                  <Image source={photo.source} style={s.storyPhoto} />
                </View>
                <Text style={s.storyLabel}>
                  {['Coast', 'Out there', 'Slow days', 'Wandering'][i]}
                </Text>
              </Touchable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

export function PhotoViewer({
  photo,
  onClose,
}: {
  photo: Photo | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!photo) return null;
  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <GestureHandlerRootView style={s.viewerStage}>
        <View style={s.viewer}>
          <View style={[s.viewerBar, { paddingTop: insets.top + 8 }]}>
            <Text style={s.viewerTitle}>{photo.title}</Text>
            <Button label="Close photo" onPress={onClose} style={s.viewerClose}>
              <X size={24} color="#fff" accessible={false} aria-hidden />
            </Button>
          </View>
          <View style={s.viewerPhoto}>
            <Image
              source={photo.source}
              resizeMode="contain"
              style={s.fill}
              accessibilityLabel={photo.title}
            />
          </View>
          <Text
            style={[s.viewerCaption, { paddingBottom: insets.bottom + 24 }]}
          >
            {photo.caption}
          </Text>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

export function ProfileScreen({
  variant,
  onBack,
}: {
  variant: 'x' | 'instagram';
  onBack: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const profile = useProfileState();
  const refresh0 = useDemoRefresh();
  const refresh1 = useDemoRefresh();
  const refresh2 = useDemoRefresh();
  const refresh3 = useDemoRefresh();
  const activeRefresh =
    [refresh0, refresh1, refresh2, refresh3][index] ?? refresh0;
  const isX = variant === 'x';
  const insets = useSafeAreaInsets();
  // On X the container starts at the very top of the screen, and the bar
  // pinned there is see-through, so the banner shows under the status bar.
  const xBar = insets.top + X_BAR;
  const renderHeader = useCallback(
    ({ scrollY }: HeaderRenderProps) => (
      <ProfileHeader
        variant={variant}
        state={profile}
        onOpen={setPhoto}
        bleed={isX ? xBar : 0}
        scrollY={scrollY}
      />
    ),
    [variant, profile, isX, xBar]
  );
  const renderPinnedHeader = useCallback(
    ({ topInset, scrollY }: HeaderRenderProps) =>
      isX ? (
        <XTopBar scrollY={scrollY} onBack={onBack} />
      ) : (
        <View style={[s.pinned, { paddingTop: topInset }]}>
          <View style={s.pinnedRow}>
            <BackButton onPress={onBack} />
            <View style={s.pinnedName}>
              <Text style={s.pinnedTitle}>rowanmiles</Text>
            </View>
            <View style={s.demoBadge}>
              <Text style={s.demoBadgeText}>IG DEMO</Text>
            </View>
          </View>
        </View>
      ),
    [isX, onBack]
  );
  const renderTabBar = useCallback(
    (props: TabBarRenderProps) => (
      <ProfileTabBar {...props} variant={variant} selectedIndex={index} />
    ),
    [index, variant]
  );
  const renderPhoto = useCallback(
    ({ item }: { item: Photo }) => <PhotoTile item={item} onOpen={setPhoto} />,
    []
  );
  const renderReel = useCallback(
    ({ item }: { item: Photo }) => (
      <PhotoTile item={item} onOpen={setPhoto} reels />
    ),
    []
  );
  return (
    <View style={s.screen}>
      {/* White over the banner, and over the strip of it that stays. */}
      {isX ? <StatusBar barStyle="light-content" /> : null}
      <DemoTabsContainer
        nativeHeaderScroll={NATIVE_HEADER_SCROLL}
        demoRefresh={activeRefresh}
        index={index}
        onIndexChange={setIndex}
        renderHeader={renderHeader}
        renderPinnedHeader={renderPinnedHeader}
        topInset={isX ? 0 : undefined}
        pinnedHeaderHeight={isX ? xBar : 56}
        renderTabBar={renderTabBar}
        tabBarHeight={52}
        estimatedHeaderHeight={355}
        pullDownBehavior={isX ? 'static' : 'stretch'}
        containerStyle={s.container}
      >
        {isX ? (
          <>
            <Tabs.Tab name="posts" label="Posts">
              <Tabs.LegendList
                data={POSTS}
                renderItem={renderPost}
                keyExtractor={keyById}
                recycleItems
                getItemType={postItemType}
                refreshControl={<RefreshControl {...refresh0} />}
              />
            </Tabs.Tab>
            <Tabs.Tab name="replies" label="Replies">
              <Tabs.LegendList
                data={REPLIES}
                renderItem={renderReply}
                keyExtractor={keyById}
                recycleItems
                getItemType={postItemType}
                refreshControl={<RefreshControl {...refresh1} />}
              />
            </Tabs.Tab>
            <Tabs.Tab name="media" label="Media">
              <Tabs.LegendList
                data={GALLERY}
                renderItem={renderPhoto}
                keyExtractor={keyById}
                numColumns={3}
                recycleItems
                getItemType={photoItemType}
                refreshControl={<RefreshControl {...refresh2} />}
              />
            </Tabs.Tab>
            <Tabs.Tab name="likes" label="Likes">
              <Tabs.LegendList
                data={LIKED_POSTS}
                renderItem={renderPost}
                keyExtractor={keyById}
                recycleItems
                getItemType={postItemType}
                refreshControl={<RefreshControl {...refresh3} />}
              />
            </Tabs.Tab>
          </>
        ) : (
          <>
            <Tabs.Tab name="grid" label="Posts">
              <Tabs.LegendList
                data={GALLERY}
                renderItem={renderPhoto}
                keyExtractor={keyById}
                numColumns={3}
                recycleItems
                getItemType={photoItemType}
                refreshControl={<RefreshControl {...refresh0} />}
              />
            </Tabs.Tab>
            <Tabs.Tab name="reels" label="Reels">
              <Tabs.LegendList
                data={GALLERY}
                renderItem={renderReel}
                keyExtractor={keyById}
                numColumns={2}
                recycleItems
                getItemType={photoItemType}
                refreshControl={<RefreshControl {...refresh1} />}
              />
            </Tabs.Tab>
            <Tabs.Tab name="tagged" label="Tagged">
              <Tabs.LegendList
                data={TAGGED_PHOTOS}
                renderItem={renderPhoto}
                keyExtractor={keyById}
                numColumns={3}
                recycleItems
                getItemType={photoItemType}
                refreshControl={<RefreshControl {...refresh2} />}
              />
            </Tabs.Tab>
          </>
        )}
      </DemoTabsContainer>
      <PhotoViewer photo={photo} onClose={() => setPhoto(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  container: { backgroundColor: '#fff' },
  header: { backgroundColor: '#fff' },
  pinned: { backgroundColor: '#fff' },
  pinnedRow: {
    height: 56,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pinnedName: { flex: 1 },
  pinnedTitle: {
    fontSize: 19,
    letterSpacing: -0.4,
    fontWeight: '800',
    color: colors.ink,
  },
  floating: {
    minWidth: 36,
    minHeight: 36,
    width: 36,
    height: 36,
    paddingHorizontal: 0,
    borderRadius: 18,
    backgroundColor: '#00000080',
  },
  xStrip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  // The banner's own size, from the top of the screen, which is where the
  // banner itself lies when this strip takes over from it.
  // Its width is spelt out: a bundled picture pinned by its left and right
  // edges alone takes the picture's own width, and then shows a different
  // part of it than the banner does.
  xStripCover: { position: 'absolute', top: 0, left: 0, width: '100%' },
  xBlurred: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  xBody: { backgroundColor: '#fff' },
  xBarRow: {
    height: X_BAR,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  xBarTitle: { flex: 1, minWidth: 0, paddingHorizontal: 6 },
  // The banner is not darkened under the name, so the name carries a shadow
  // to stay readable over a pale part of it.
  xBarName: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: '#fff',
    textShadowColor: '#00000099',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  xBarPosts: {
    fontSize: 12,
    color: '#fff',
    marginTop: 1,
    textShadowColor: '#00000099',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  demoBadge: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 4,
    marginRight: 8,
  },
  demoBadgeText: {
    fontSize: 9,
    letterSpacing: 0.8,
    color: colors.muted,
    fontWeight: '700',
  },
  cover: { width: '100%', height: 132 },
  xProfileTop: {
    marginTop: -X_AVATAR_OVERLAP,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  xAvatar: { transformOrigin: 'left bottom' },
  xActions: { flexDirection: 'row', gap: 8, marginBottom: 2 },
  xAction: {
    minWidth: 40,
    minHeight: 40,
    width: 40,
    height: 40,
    paddingHorizontal: 0,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#cfd9d4',
    backgroundColor: '#fff',
  },
  xBio: { paddingHorizontal: 16, paddingTop: 9, paddingBottom: 14 },
  xButtons: { flexDirection: 'row', gap: 10, marginTop: 14 },
  xButton: { flex: 1, minHeight: 42, borderRadius: 21 },
  xOutline: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#cfd9d4' },
  profileNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  profileName: {
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: colors.ink,
  },
  handle: { fontSize: 14, color: '#697980', marginTop: 2 },
  bio: { fontSize: 15, lineHeight: 21, color: colors.ink, marginTop: 12 },
  profileDetails: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 12,
    rowGap: 4,
    marginTop: 10,
  },
  profileDetail: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  location: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
  },
  xStats: { flexDirection: 'row', gap: 18, marginTop: 11 },
  statText: { fontSize: 13, color: colors.muted },
  bold: { fontWeight: '700', color: colors.ink },
  instagramBio: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
  igProfileTop: {
    flexDirection: 'row',
    gap: 22,
    alignItems: 'center',
    marginBottom: 14,
  },
  igStats: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  igStat: { alignItems: 'center' },
  igStatValue: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.ink,
  },
  igStatLabel: { fontSize: 12, color: colors.ink, marginTop: 3 },
  igName: { fontSize: 14, fontWeight: '700', color: colors.ink },
  creator: { fontSize: 13, color: colors.muted, marginTop: 2 },
  igBio: { marginTop: 4 },
  igBioLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  igBioText: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
  },
  igLocation: { fontSize: 13, color: '#3b6278', marginTop: 4 },
  igButtons: { flexDirection: 'row', gap: 8, marginTop: 14 },
  igButton: { flex: 1, borderRadius: 9 },
  aboutBio: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
    paddingVertical: 12,
  },
  stories: { flexDirection: 'row', gap: 18, paddingTop: 20 },
  story: { alignItems: 'center', gap: 5 },
  storyPhotoRing: {
    width: 61,
    height: 61,
    borderRadius: 31,
    borderWidth: 1,
    borderColor: '#d8ddda',
    padding: 3,
  },
  storyPhoto: { width: '100%', height: '100%', borderRadius: 29 },
  storyLabel: { fontSize: 10, color: colors.ink },
  post: {
    padding: 14,
    flexDirection: 'row',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#dce2de',
  },
  postBody: { flex: 1, minWidth: 0 },
  postByline: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  postName: { fontSize: 14, fontWeight: '800', color: colors.ink },
  postMeta: { flex: 1, fontSize: 12, color: '#718079' },
  postText: { fontSize: 15, lineHeight: 21, color: colors.ink, marginTop: 4 },
  replyTo: { fontSize: 12, color: colors.muted, marginTop: 4 },
  blue: { color: '#1d9bf0' },
  postPhoto: {
    width: '100%',
    aspectRatio: 1.35,
    marginTop: 11,
    borderRadius: 14,
    overflow: 'hidden',
  },
  postCounts: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 12,
    paddingRight: 10,
  },
  postCount: { color: '#718079', fontSize: 12 },
  postCountItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tileTouch: { flex: 1 },
  tile: {
    width: '100%',
    aspectRatio: 0.8,
    borderWidth: 1,
    borderColor: '#fff',
    overflow: 'hidden',
  },
  reelTile: { aspectRatio: 0.65 },
  fill: { width: '100%', height: '100%' },
  reelCaption: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 10,
    backgroundColor: '#00000055',
  },
  reelTitle: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  reelPlay: {
    flexShrink: 1,
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  reelViews: { color: '#eee', fontSize: 9, marginTop: 3 },
  viewerStage: { flex: 1, backgroundColor: '#e7ebe4', alignItems: 'center' },
  viewer: { flex: 1, width: '100%', maxWidth: 600, backgroundColor: '#14201c' },
  viewerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  viewerTitle: { flex: 1, color: '#fff', fontSize: 19, fontWeight: '700' },
  viewerClose: { backgroundColor: '#ffffff15', paddingHorizontal: 0 },
  viewerPhoto: { flex: 1, width: '100%', marginVertical: 18 },
  viewerCaption: {
    color: '#ccd8d0',
    fontSize: 16,
    lineHeight: 24,
    paddingHorizontal: 24,
  },
});
