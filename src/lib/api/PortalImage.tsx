import React from 'react';
import { Image, type ImageProps } from 'expo-image';

import { usePortalImageSource } from './usePortalImage';

export interface PortalImageProps extends Omit<ImageProps, 'source'> {
  /**
   * Where the picture is: a path on the portal (`audit/photos/x.jpg`, `/uploads/x.jpg`), an absolute address on the portal, an
   * address on another host, or a local file. Null, undefined or blank draws nothing.
   */
  uri: string | null | undefined;
  /** Drawn in place of the picture while the person's headers are being read (a moment, and only for a portal picture). Default nothing. */
  pending?: React.ReactNode;
}

/**
 * An expo-image whose source is made by `usePortalImageSource`: the person's bearer goes with a picture that is on the portal,
 * and with no other. Every other prop is the image's own (`contentFit`, `style`, `onError`, `cachePolicy`, `testID`...).
 *
 * Use it for a picture the portal serves. For a picture that has a fallback of its own to show while it waits (an avatar's
 * initials, a feed picture's tile), read `usePortalImageSource` yourself.
 */
export function PortalImage({ uri, pending = null, ...image }: PortalImageProps) {
  const source = usePortalImageSource(uri);
  if (source === null) return <>{typeof uri === 'string' && uri.trim() !== '' ? pending : null}</>;
  return <Image {...image} source={source} />;
}
