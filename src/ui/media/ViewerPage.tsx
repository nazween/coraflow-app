import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { Image, type ImageLoadEventData } from 'expo-image';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { PortalImage } from '@/lib/api';

import type { Size } from './zoomMath';

/** Where a page's picture is: still coming, drawn, or could not be loaded. */
export type PageStatus = 'loading' | 'loaded' | 'error';

/** One photo of the viewer. */
export interface ViewerPhoto {
  /**
   * Where the photo is: a path on the portal (`audit/photos/x.jpg`), an absolute address on the portal or another host, or a file
   * on this phone. It loads through `PortalImage`, so the person's bearer goes with a photo on the portal and with no other.
   */
  uri: string | null | undefined;
  /** Headers the photo's server wants, when the caller already has them (then `uri` is loaded as it is, with them). */
  headers?: Record<string, string>;
  /** What a screen reader calls the photo. Default "Photo 2 of 5". */
  label?: string;
  /** A line under the photo ("23 Nov, 10:00 · by Alex"). */
  caption?: string;
  /** Whether "Mark up" is offered for this photo (only when the viewer was given `onAnnotate`). Default true. */
  markable?: boolean;
}

/** The key a page's own facts (its status, its size, its retries) are kept under: it changes when the photo at a place does. */
export function pageKey(photo: ViewerPhoto | undefined, index: number): string {
  return `${index}:${photo?.uri ?? ''}`;
}

export interface ViewerPageProps {
  photo: ViewerPhoto;
  /** Which page (from 0): where it sits in the row of pages. */
  index: number;
  pageKey: string;
  /** Pages are as large as the screen. */
  width: number;
  height: number;
  /** Only the page that is shown is zoomed: the neighbours wait beside it at 1x. */
  current: boolean;
  scale: SharedValue<number>;
  x: SharedValue<number>;
  y: SharedValue<number>;
  onStatus: (key: string, status: PageStatus) => void;
  onNatural: (key: string, size: Size) => void;
  testID: string;
}

/**
 * One page of the viewer: the photo "contained" in a view as large as the screen, which the gestures scale and move when it is the
 * page that is shown. It reports to the viewer when its picture has loaded (with the photo's own size, which the gesture needs to
 * keep the photo inside its edges) or has failed; the viewer draws the spinner and the error over the page that is shown.
 */
export function ViewerPage({ photo, index, pageKey: key, width, height, current, scale, x, y, onStatus, onNatural, testID }: ViewerPageProps) {
  const blank = typeof photo.uri !== 'string' || photo.uri.trim() === '';

  // A photo with no address cannot load: it is the error state at once.
  useEffect(() => {
    if (blank) onStatus(key, 'error');
  }, [blank, key, onStatus]);

  const zoomStyle = useAnimatedStyle(() =>
    current
      ? { transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }
      : { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] },
  );

  const handleLoad = (event: ImageLoadEventData) => {
    const size = event?.source;
    if (size && size.width > 0 && size.height > 0) onNatural(key, { width: size.width, height: size.height });
    onStatus(key, 'loaded');
  };
  const handleError = () => onStatus(key, 'error');

  const image = {
    testID: `${testID}-image-${index}`,
    contentFit: 'contain' as const,
    // expo-image shrinks a "contained" picture to the size it is drawn at (allowDownscaling, on by default), so a zoom would only
    // enlarge a screen-sized bitmap and show no more detail. The page that is shown keeps the photo's full size; the neighbours,
    // which wait at 1x, stay shrunk to save memory. expo-image reloads the picture when this prop changes (from its cache).
    allowDownscaling: !current,
    transition: 150,
    accessible: false,
    accessibilityIgnoresInvertColors: true,
    onLoad: handleLoad,
    onError: handleError,
    style: StyleSheet.absoluteFill,
  };

  return (
    <Animated.View testID={`${testID}-page-${index}`} accessible={false} style={[styles.page, { left: index * width, width, height }, zoomStyle]}>
      {blank ? null : photo.headers && typeof photo.uri === 'string' ? (
        <Image {...image} source={{ uri: photo.uri, headers: photo.headers }} />
      ) : (
        <PortalImage {...image} uri={photo.uri} />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: { position: 'absolute', top: 0 },
});
