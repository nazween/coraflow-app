/**
 * The React side of `portalSource.ts`: the person's headers for a picture on the portal, read once and kept while the
 * component lives, and the source of one picture or of a list of them.
 *
 * `authHeaders()` is async (the token getter may be), but expo-image wants its `source` at render. So a picture on the
 * portal has no source for the first moment (the hooks return null), then gets `{uri, headers}`. A picture that is not on the
 * portal, and a local file, has its source at once and costs no async work at all.
 *
 * The headers are read when a component with a portal picture mounts, not kept for the life of the app: a person who signs out
 * and another who signs in each get their own token.
 */
import { useEffect, useMemo, useState } from 'react';

import { authHeaders } from './authHeaders';
import { portalImageSourceWith, portalImageTarget, type PortalImageSource } from './portalSource';

type Headers = Record<string, string>;

// Many pictures mount at once (a list of avatars): the ones that mount together share one read.
let reading: Promise<Headers> | null = null;

function readHeaders(): Promise<Headers> {
  if (reading === null) {
    const started = authHeaders().then(
      (headers) => headers,
      () => ({}) as Headers,
    );
    reading = started;
    // Cleared on a later turn, so a read that finishes at once is still shared by the siblings that mount in the same pass.
    void started.then(() => {
      if (reading === started) reading = null;
    });
  }
  return reading;
}

/**
 * The headers for pictures on the portal, or null until they are read (and always null while `enabled` is false: nothing is
 * read for a screen that shows no portal picture). A token that cannot be read gives the headers without Authorization: the
 * picture then fails to load and its fallback shows, which is what a signed-out phone should see.
 */
export function usePortalImageHeaders(enabled = true): Headers | null {
  const [headers, setHeaders] = useState<Headers | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    void readHeaders().then((resolved) => {
      if (alive) setHeaders(resolved);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);

  return enabled ? headers : null;
}

/**
 * The expo-image source of one picture: `{uri}` for another host or a local file, `{uri, headers}` for the portal, null for no
 * picture and, for a moment, for a portal picture whose headers are still being read.
 */
export function usePortalImageSource(value: string | null | undefined): PortalImageSource | null {
  const target = portalImageTarget(value);
  const headers = usePortalImageHeaders(target !== null && target.portal);
  // The same object while nothing changed, so the image is not asked to load again for a render that changed nothing about it.
  return useMemo(() => portalImageSourceWith(value, headers), [value, headers]);
}

/**
 * The sources of a list of pictures, in the same order: one read of the headers for all of them, and none when none is on the
 * portal. A new array each render, as the list given.
 */
export function usePortalImageSources(values: readonly (string | null | undefined)[]): (PortalImageSource | null)[] {
  const headers = usePortalImageHeaders(values.some((value) => portalImageTarget(value)?.portal === true));
  return values.map((value) => portalImageSourceWith(value, headers));
}

/**
 * Photos in the shape of the kit's `PhotoStrip` (`{uri, headers?, ...}`) made ready to draw: a path on the portal becomes an
 * absolute address with the person's headers, any other address and a local file stay as they are, and every other field
 * (`id`, `label`, `caption`, `state`) is kept. A photo on the portal is left out for the moment its headers are being read, and
 * one with no address is left out for good: the strip never draws a picture it cannot load.
 */
export function usePortalPhotos<T extends { uri: string; headers?: Record<string, string> }>(photos: readonly T[]): T[] {
  const sources = usePortalImageSources(photos.map((photo) => photo.uri));
  const ready: T[] = [];
  photos.forEach((photo, index) => {
    const source = sources[index];
    if (!source) return;
    ready.push(source.headers ? { ...photo, uri: source.uri, headers: source.headers } : { ...photo, uri: source.uri });
  });
  return ready;
}
