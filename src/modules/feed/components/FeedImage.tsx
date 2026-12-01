import React, { useState } from 'react';
import { View, type DimensionValue } from 'react-native';
import { Image } from 'expo-image';

import { usePortalImageSource } from '@/lib/api';
import { getNetMonitor } from '@/lib/net';
import { Icon, PressableScale, useTheme } from '@/ui';

import { InstagramGlyph } from './Glyphs';

/**
 * Which mark a picture that cannot load wears: the Instagram mark for an Instagram picture, the kit's camera for the rest,
 * and none ('plain') for a picture that has its own mark drawn over it (the play mark of a video).
 */
export type FeedImageFallback = 'photo' | 'instagram' | 'plain';

/** How many failed addresses are kept at most. The oldest is forgotten first. */
const MAX_REMEMBERED = 500;

/**
 * The addresses that failed to load, for the life of the app. A component that is drawn again (the Instagram strip when the
 * filter goes back to All, a card that scrolls back in) does not ask for a dead link again, and the strip stays hidden
 * instead of showing its heading over empty tiles until every tile has failed once more. Only the address is kept: a fresh
 * link from the server is always tried. A failure while the phone has no connection is not kept, since it says nothing
 * about the link; that picture is tried again the next time it is drawn.
 */
const failedUris = new Set<string>();

/** True when this address has failed to load before (while the phone was online). */
export function hasImageFailed(uri: string | null | undefined): boolean {
  return typeof uri === 'string' && failedUris.has(uri);
}

/** Remembers an address that failed to load, unless the phone is offline. */
export function rememberFailedImage(uri: string): void {
  let online = true;
  try {
    online = getNetMonitor().isOnline();
  } catch {
    // No monitor to ask: count the phone as online, the same default the monitor itself has.
  }
  if (!online) return;
  failedUris.delete(uri);
  failedUris.add(uri);
  while (failedUris.size > MAX_REMEMBERED) {
    const oldest = failedUris.values().next().value;
    if (oldest === undefined) break;
    failedUris.delete(oldest);
  }
}

/** Forgets every failed address. For tests only: each test starts with nothing remembered. */
export function resetFailedImagesForTests(): void {
  failedUris.clear();
}

export interface ImagePlaceholderProps {
  fallback?: FeedImageFallback;
  /** The size of the picture it stands in for, so the layout does not jump. */
  width: DimensionValue;
  height: DimensionValue;
  /** The mark's size. Default 32. */
  glyphSize?: number;
  testID?: string;
}

/**
 * What shows where a picture cannot: a neutral tile in the theme's secondary background (`fill`) with a mark in the middle.
 * It is decoration. A screen reader skips it, so the control around it (a tile, a card) keeps speaking for itself.
 */
export function ImagePlaceholder({ fallback = 'photo', width, height, glyphSize = 32, testID = 'feed-image-placeholder' }: ImagePlaceholderProps) {
  const { color } = useTheme();
  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ width, height, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' }}
    >
      {fallback === 'instagram' ? (
        <InstagramGlyph size={glyphSize} color={color.muted} />
      ) : fallback === 'photo' ? (
        <Icon name="camera" size={glyphSize} color={color.muted} />
      ) : null}
    </View>
  );
}

export interface FeedImageProps {
  /** The picture's address. Null, empty or one that failed to load shows the placeholder. */
  uri: string | null | undefined;
  fallback?: FeedImageFallback;
  /** The box of the picture. The placeholder has the same one. */
  width: DimensionValue;
  height: DimensionValue;
  /** The mark's size in the placeholder. Default 32. */
  glyphSize?: number;
  /** The picture's own test id; the placeholder's is the same with "-placeholder" added. */
  testID?: string;
  /**
   * Said by a screen reader for the picture, as an image (or, with `onPress`, as an image button: give the words of the button, such
   * as "Photo 2 of 5, opens full screen"). Without it the picture is hidden from a screen reader.
   */
  accessibilityLabel?: string;
  /** The picture failed to load: called with the address that failed (a strip uses it to hide itself when none loads). */
  onFail?: (uri: string) => void;
  /**
   * Makes the picture a button that opens it full screen. Only a picture that is drawn is one: the placeholder of a picture that
   * cannot load, and the tile while the headers are read, press nothing. The button's test id is the picture's with "-open".
   */
  onPress?: () => void;
  /** The button's view (only with `onPress`): screen reader focus goes back to it when the full-screen viewer closes. */
  buttonRef?: React.Ref<View>;
}

/**
 * An expo-image that falls back to a placeholder of its own size. A picture that cannot load (an expired Instagram link
 * answers 403, a deleted file 404, a phone with no signal) never leaves a blank or broken box. The failed address is
 * remembered, not the fact that something failed: when a card is recycled for another entry, or the server sends a fresh
 * link, the new address is tried. An address that failed before (see `failedUris`) shows the placeholder at once.
 */
export function FeedImage({ uri, fallback = 'photo', width, height, glyphSize, testID = 'feed-image', accessibilityLabel, onFail, onPress, buttonRef }: FeedImageProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  // A staff post's photo is a file on the portal, which serves files to signed-in people only: it is loaded with the person's
  // bearer. An Instagram or ibb.co picture, or any other host, is loaded as it is with no header.
  const source = usePortalImageSource(uri);

  if (typeof uri !== 'string' || uri.trim() === '' || failedUri === uri || hasImageFailed(uri)) {
    return <ImagePlaceholder testID={`${testID}-placeholder`} fallback={fallback} width={width} height={height} glyphSize={glyphSize} />;
  }

  // The headers of a portal picture are being read (a moment): a plain tile of the picture's size, with no mark, so the layout
  // holds and the camera mark does not flash. It is not a failure, so nothing is remembered.
  if (source === null) {
    return <ImagePlaceholder testID={`${testID}-pending`} fallback="plain" width={width} height={height} />;
  }

  // A picture that opens is a button, and says so as one; the picture inside it is then not a stop of its own.
  const a11y =
    accessibilityLabel && !onPress
      ? ({ accessible: true, accessibilityRole: 'image', accessibilityLabel } as const)
      : ({ accessible: false } as const);

  const image = (
    <Image
      testID={testID}
      source={source}
      contentFit="cover"
      {...a11y}
      onError={() => {
        rememberFailedImage(uri);
        setFailedUri(uri);
        onFail?.(uri);
      }}
      style={{ width, height }}
    />
  );

  if (!onPress) return image;
  return (
    <PressableScale
      ref={buttonRef}
      testID={`${testID}-open`}
      accessibilityRole="imagebutton"
      accessibilityLabel={accessibilityLabel ?? 'Photo, opens full screen'}
      scaleTo={1}
      pressedOpacity={0.9}
      onPress={onPress}
      style={{ width, height }}
    >
      {image}
    </PressableScale>
  );
}
