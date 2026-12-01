import React, { useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, ScrollView, View, findNodeHandle, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useRecyclingState } from '@shopify/flash-list';

import { PhotoViewer, PressableScale, openPhotoLabel, photoName, toast, useTheme, type ViewerPhoto } from '@/ui';

import { youtubeThumbnailUrl, youtubeWatchUrl } from '../items';
import type { FeedMedia } from '../types';

import { FeedImage, type FeedImageFallback } from './FeedImage';
import { PlayGlyph } from './Glyphs';

/** The box of a photo: 4 by 3, fixed, so a card has its height before the picture has loaded and the list does not jump. */
export const IMAGE_ASPECT = 4 / 3;
/** The box of a video thumbnail. YouTube's thumbnail is 4 by 3 with a black band above and below; a 16 by 9 box crops the bands. */
export const VIDEO_ASPECT = 16 / 9;

const DOT = 7;
const PLAY_SIZE = 56;

/** Opens an address in the system browser (or the app that owns it). A failure says so in a toast. */
export async function openExternal(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    toast({ message: "Couldn't open that link.", tone: 'danger' });
    return false;
  }
}

export interface MediaPagerProps {
  media: FeedMedia;
  /** The entry's key. FlashList hands a card to another entry when it recycles it; the page starts again at the first photo then. */
  itemKey: string;
  /** The mark a picture that cannot load wears: the Instagram mark on an Instagram card, the camera on the rest. */
  fallback?: FeedImageFallback;
  testID?: string;
}

/**
 * The pictures of a card. Photos are an expo-image in a fixed 4 by 3 box; with several, the box pages sideways and page
 * dots show where the person is (a screen reader hears one adjustable "Photos" control with "Photo 2 of 4", and swipes up
 * or down to change page). A YouTube entry shows YouTube's own thumbnail with a play mark and opens the video when pressed.
 * No media draws nothing.
 *
 * A picture that cannot load (an expired link, a deleted file, no signal) shows a placeholder of the same size in its place,
 * so the card keeps its height and its caption, its link and its heart stay as they are.
 *
 * A tap on a photo opens it full screen in the shared viewer (pinch and double-tap zoom, and paging between the photos of the post),
 * at the photo that was tapped; the card's own pager follows the viewer, so it shows the photo the person left on. A screen reader
 * double-taps the "Photos" control to open the photo it is on. A photo that cannot load is not a button.
 */
export function MediaPager({ media, itemKey, fallback = 'photo', testID = 'feed-media' }: MediaPagerProps) {
  if (media.type === 'youtube') return <VideoThumbnail id={media.url} testID={testID} />;
  if (media.type === 'image' && media.images.length > 0) {
    return <PhotoPager images={media.images} itemKey={itemKey} fallback={fallback} testID={testID} />;
  }
  return null;
}

function VideoThumbnail({ id, testID }: { id: string | null; testID: string }) {
  const { color, solidInk, radius } = useTheme();
  const thumbnail = youtubeThumbnailUrl(id);
  const watch = youtubeWatchUrl(id);
  if (thumbnail === null || watch === null) return null;
  return (
    <PressableScale
      testID={`${testID}-video`}
      accessibilityRole="link"
      accessibilityLabel="Play video on YouTube"
      accessibilityHint="Opens the video outside the app"
      onPress={() => void openExternal(watch)}
      style={{ aspectRatio: VIDEO_ASPECT, borderRadius: radius.seg, overflow: 'hidden', backgroundColor: color.fill }}
    >
      {/* The play mark sits in the middle, so a thumbnail that cannot load is a plain tile under it, with no mark of its own. */}
      <FeedImage testID={`${testID}-video-image`} uri={thumbnail} fallback="plain" width="100%" height="100%" />
      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
        <View
          style={{
            width: PLAY_SIZE,
            height: PLAY_SIZE,
            borderRadius: PLAY_SIZE / 2,
            backgroundColor: color.lagoon,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <PlayGlyph size={26} color={solidInk} />
        </View>
      </View>
    </PressableScale>
  );
}

function PhotoPager({ images, itemKey, fallback, testID }: { images: string[]; itemKey: string; fallback: FeedImageFallback; testID: string }) {
  const { color, radius, space } = useTheme();
  const [page, setPage] = useRecyclingState(0, [itemKey]);
  // The photo that is open full screen (from 0), or null. It starts again when FlashList hands the card to another entry.
  const [viewing, setViewing] = useRecyclingState<number | null>(null, [itemKey]);
  const [width, setWidth] = useState(0);
  const scroller = useRef<ScrollView>(null);
  // What opened the viewer (the photo's button, or the "Photos" control of several): screen reader focus goes back to it on close.
  const opener = useRef<View>(null);
  const many = images.length > 1;
  const current = Math.min(page, images.length - 1);

  const viewerPhotos = useMemo<ViewerPhoto[]>(() => images.map((uri) => ({ uri })), [images]);

  const goTo = (next: number, animated = true) => {
    const clamped = Math.max(0, Math.min(images.length - 1, next));
    setPage(clamped);
    scroller.current?.scrollTo({ x: clamped * width, animated });
  };

  /** The words of the button a photo is: "Photo 2 of 4, opens full screen". */
  const openLabel = (index: number) => openPhotoLabel(photoName(index, images.length));

  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    setPage(Math.max(0, Math.min(images.length - 1, Math.round(event.nativeEvent.contentOffset.x / width))));
  };

  const box = (
    <View
      testID={testID}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={{ aspectRatio: IMAGE_ASPECT, borderRadius: radius.seg, overflow: 'hidden', backgroundColor: color.fill }}
    >
      {!many || width <= 0 ? (
        <FeedImage
          testID={`${testID}-image-0`}
          uri={images[0]}
          fallback={fallback}
          width="100%"
          height="100%"
          glyphSize={40}
          accessibilityLabel={openLabel(0)}
          onPress={() => setViewing(0)}
          buttonRef={many ? undefined : opener}
        />
      ) : (
        // Keyed by the entry: when FlashList hands this card to another entry, the scroller starts again at the first photo,
        // together with the page number (`useRecyclingState`), instead of keeping the old entry's offset.
        <ScrollView
          key={itemKey}
          ref={scroller}
          testID={`${testID}-scroll`}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={settle}
          scrollEventThrottle={16}
          accessible={false}
        >
          {images.map((uri, index) => (
            <FeedImage
              key={`${index}:${uri}`}
              testID={`${testID}-image-${index}`}
              uri={uri}
              fallback={fallback}
              width={width}
              height={width / IMAGE_ASPECT}
              glyphSize={40}
              accessibilityLabel={openLabel(index)}
              onPress={() => setViewing(index)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );

  const viewer = (
    <PhotoViewer
      photos={viewerPhotos}
      index={viewing}
      onIndexChange={(next) => {
        setViewing(next);
        // The card's pager follows, with no slide, so it is on the photo the person left the viewer on.
        goTo(next, false);
      }}
      onClose={() => {
        // A test renderer has no native views: there is nothing to focus there.
        const handle = findNodeHandle(opener.current);
        if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle);
        setViewing(null);
      }}
      testID={`${testID}-viewer`}
    />
  );

  if (!many) {
    return (
      <>
        {box}
        {viewer}
      </>
    );
  }

  return (
    <>
      <View
        ref={opener}
        testID={`${testID}-pager`}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Photos"
        accessibilityValue={{ text: `Photo ${current + 1} of ${images.length}` }}
        accessibilityHint="Double tap to open the photo full screen"
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => goTo(current + (event.nativeEvent.actionName === 'increment' ? 1 : -1))}
        onAccessibilityTap={() => setViewing(current)}
        style={{ gap: space.sm }}
      >
        {box}
        <View testID={`${testID}-dots`} style={{ flexDirection: 'row', justifyContent: 'center', gap: space.sm }}>
          {images.map((uri, index) => (
            <View
              key={`${index}:${uri}`}
              testID={`${testID}-dot-${index}`}
              style={{
                width: DOT,
                height: DOT,
                borderRadius: DOT / 2,
                backgroundColor: index === current ? color.lagoon : color.muted,
                opacity: index === current ? 1 : 0.35,
              }}
            />
          ))}
        </View>
      </View>
      {viewer}
    </>
  );
}
