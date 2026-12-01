import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ScrollView,
  View,
  findNodeHandle,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { PortalImage } from '@/lib/api';
import { PhotoViewer, PressableScale, Text, openPhotoLabel, useTheme, type ViewerPhoto } from '@/ui';

import type { TaskPhoto } from '../types';

/** The box of a photo in the pager: 4 by 3, fixed, so the screen has its height before the picture has loaded. */
export const PHOTO_ASPECT = 4 / 3;
const DOT = 7;

/** "Inspection photo" or "Action photo": where the picture comes from. */
export function photoSource(photo: TaskPhoto): string {
  return photo.source === 'inspection' ? 'Inspection photo' : 'Action photo';
}

/** What a screen reader calls a photo: where it comes from and its place, "Inspection photo 2 of 4" (no place for a lone photo). */
export function taskPhotoName(photo: TaskPhoto, position: number, total: number): string {
  return total > 1 ? `${photoSource(photo)} ${position + 1} of ${total}` : photoSource(photo);
}

interface PagerProps {
  photos: readonly TaskPhoto[];
  index: number;
  width: number;
  /** The height of one page. */
  height: number;
  onIndex: (index: number) => void;
  renderPage: (photo: TaskPhoto, index: number) => React.ReactNode;
  testID: string;
  /** What a screen reader says for the whole pager. */
  accessibilityLabel: string;
  /** The pager's own view, the one a screen reader stops on: focus goes back to it when the full-screen viewer closes. */
  focusRef?: React.Ref<View>;
}

/**
 * A horizontal pager of equal pages: it reports the page it settled on, moves a page for a screen reader's swipe up or down, and
 * follows `index` when it is changed from outside (the full-screen viewer paged to another photo), with no slide.
 */
function Pager({ photos, index, width, height, onIndex, renderPage, testID, accessibilityLabel, focusRef }: PagerProps) {
  const ref = useRef<ScrollView>(null);
  // The page the pager moved to by itself (a swipe, a screen reader's adjust): it is already scrolling there, so the jump below,
  // which is for a change from outside, must not cut its slide short.
  const ownMove = useRef<number | null>(null);

  useEffect(() => {
    if (width <= 0) return;
    if (ownMove.current === index) {
      ownMove.current = null;
      return;
    }
    ownMove.current = null;
    ref.current?.scrollTo({ x: index * width, y: 0, animated: false });
  }, [index, width]);

  const report = (next: number) => {
    if (next !== index) ownMove.current = next;
    onIndex(next);
  };

  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    report(Math.max(0, Math.min(photos.length - 1, next)));
  };

  const move = (event: AccessibilityActionEvent) => {
    const step = event.nativeEvent.actionName === 'increment' ? 1 : event.nativeEvent.actionName === 'decrement' ? -1 : 0;
    const next = Math.max(0, Math.min(photos.length - 1, index + step));
    if (next === index) return;
    ref.current?.scrollTo({ x: next * width, animated: true });
    report(next);
  };

  return (
    <View
      ref={focusRef}
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: `Photo ${index + 1} of ${photos.length}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={move}
      style={{ width, height }}
    >
      <ScrollView
        ref={ref}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={settle}
        accessible={false}
        importantForAccessibility="no"
        style={{ width, height }}
      >
        {photos.map((photo, position) => (
          <View key={`${photo.url}-${position}`} style={{ width, height }}>
            {renderPage(photo, position)}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export interface PhotoPagerProps {
  photos: readonly TaskPhoto[];
  testID?: string;
}

/**
 * The pictures of an audit task, in a horizontal pager with dots under it. A tap opens the picture full screen in the shared photo
 * viewer (pinch and double-tap zoom, paging between the task's photos, swipe down to close); the pager under it follows the viewer,
 * so it shows the photo the person left on. A screen reader hears one adjustable "Photos" control ("Photo 2 of 4"), and swipes up or
 * down to change page; each photo is an image button that says it opens full screen. Nothing is drawn for no pictures.
 */
export function PhotoPager({ photos, testID = 'task-photos' }: PhotoPagerProps) {
  const { color, space, radius } = useTheme();
  const window = useWindowDimensions();
  const [width, setWidth] = useState(Math.max(0, window.width - space.gutter * 2));
  const [index, setIndex] = useState(0);
  const [viewing, setViewing] = useState<number | null>(null);
  const pagerRef = useRef<View>(null);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0) setWidth(next);
  }, []);

  const viewerPhotos = useMemo<ViewerPhoto[]>(
    () => photos.map((photo, position) => ({ uri: photo.url, label: taskPhotoName(photo, position, photos.length) })),
    [photos],
  );

  if (photos.length === 0) return null;
  const height = Math.round(width / PHOTO_ASPECT);

  return (
    <View testID={testID} onLayout={onLayout} style={{ marginHorizontal: space.gutter, gap: space.sm }}>
      <View style={{ borderRadius: radius.seg, overflow: 'hidden', backgroundColor: color.fill }}>
        <Pager
          testID={`${testID}-pager`}
          photos={photos}
          index={index}
          width={width}
          height={height}
          onIndex={setIndex}
          focusRef={pagerRef}
          accessibilityLabel="Photos"
          renderPage={(photo, position) => (
            <PressableScale
              testID={`${testID}-photo-${position}`}
              scaleTo={1}
              pressedOpacity={0.85}
              accessibilityRole="imagebutton"
              accessibilityLabel={openPhotoLabel(taskPhotoName(photo, position, photos.length))}
              onPress={() => setViewing(position)}
              style={{ width, height }}
            >
              <PortalImage uri={photo.url} contentFit="cover" accessible={false} style={{ width, height }} />
            </PressableScale>
          )}
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {photos.length > 1
          ? photos.map((photo, position) => (
              <View
                key={`${photo.url}-${position}`}
                testID={`${testID}-dot-${position}`}
                style={{
                  width: DOT,
                  height: DOT,
                  borderRadius: DOT / 2,
                  backgroundColor: position === index ? color.lagoon : color.sep,
                }}
              />
            ))
          : null}
      </View>
      <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
        {photoSource(photos[Math.min(index, photos.length - 1)])}
        {photos.length > 1 ? ` · ${index + 1} of ${photos.length}` : ''}
      </Text>
      <PhotoViewer
        photos={viewerPhotos}
        index={viewing}
        onIndexChange={(next) => {
          setViewing(next);
          setIndex(next);
        }}
        onClose={() => {
          // Screen reader focus goes back to the pager the photo was opened from (a test renderer has no native view to focus).
          const handle = findNodeHandle(pagerRef.current);
          if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle);
          setViewing(null);
        }}
        testID="task-photo-viewer"
      />
    </View>
  );
}
