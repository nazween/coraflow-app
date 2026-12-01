/**
 * Turns the poster view into a PNG and hands it to the share sheet (NL-02, decision D11).
 *
 *   makeImageFromView(ref)  ->  encodeToBase64  ->  a file in the cache folder  ->  expo-sharing
 *
 * The snapshot is the view at the phone's pixel ratio (1080 points is 3240 pixels on a 3x phone), so it is drawn down to
 * 1080 pixels wide on a Skia surface before it is encoded: a chat app needs no more, and the PNG stays small. The file lives in `<cache>/league-posters/` and holds only public league information. On iOS it is deleted when the
 * share sheet closes; on Android the chooser reports "done" before the chosen app has read the file, so it stays until the
 * next poster is made (each run first empties the folder) or the system clears the cache.
 */
import type { Component, RefObject } from 'react';
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ImageFormat, Skia, makeImageFromView, type SkImage } from '@shopify/react-native-skia';

/** The folder inside the cache directory that holds the posters. */
export const POSTER_DIR_NAME = 'league-posters';

/** The width in pixels of the shared picture. */
export const POSTER_PIXEL_WIDTH = 1080;

/** Mitchell's cubic filter (B = C = 1/3): a soft, even downscale for text and flags. */
const CUBIC_B = 1 / 3;
const CUBIC_C = 1 / 3;

/**
 * The picture drawn down to `POSTER_PIXEL_WIDTH` pixels wide, keeping its shape. Returns `null` when it is already that
 * narrow or no surface can be made (the caller then encodes the snapshot as it is). The caller disposes what comes back.
 */
export function scalePosterImage(image: SkImage): SkImage | null {
  const width = image.width();
  const height = image.height();
  if (width <= POSTER_PIXEL_WIDTH || height <= 0) return null;
  const targetHeight = Math.max(1, Math.round((height * POSTER_PIXEL_WIDTH) / width));

  // A GPU surface draws a snapshot whether it lives on the GPU or in memory; the CPU surface is the fallback.
  const surface = Skia.Surface.MakeOffscreen(POSTER_PIXEL_WIDTH, targetHeight) ?? Skia.Surface.Make(POSTER_PIXEL_WIDTH, targetHeight);
  if (!surface) return null;
  try {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    surface
      .getCanvas()
      .drawImageRectCubic(
        image,
        Skia.XYWHRect(0, 0, width, height),
        Skia.XYWHRect(0, 0, POSTER_PIXEL_WIDTH, targetHeight),
        CUBIC_B,
        CUBIC_C,
        paint,
      );
    surface.flush();
    return surface.makeImageSnapshot();
  } finally {
    surface.dispose();
  }
}

export type PosterShareResult = 'shared' | 'unavailable';

/** Deletes whatever an earlier poster left in the folder. Best effort: a busy file is not an error. */
function emptyFolder(dir: Directory): void {
  try {
    for (const entry of dir.list()) {
      try {
        entry.delete();
      } catch {
        // Another run may still be using it; the next poster tries again.
      }
    }
  } catch {
    // An unreadable folder is treated as empty.
  }
}

/**
 * Draws `view` to a PNG and opens the share sheet for it.
 *
 * Resolves `'shared'` once the sheet has been shown, and `'unavailable'` (nothing drawn, nothing written) when the phone has no
 * share sheet. Rejects when the view cannot be drawn (it is not on screen yet, or has no size) or the file cannot be written;
 * the caller says so in a toast.
 */
export async function sharePoster(view: RefObject<unknown>, fileName: string, title: string): Promise<PosterShareResult> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';

  const image = await makeImageFromView(view as RefObject<Component<unknown, unknown> | null>);
  if (!image) throw new Error('The poster could not be drawn.');
  let base64: string;
  let scaled: SkImage | null = null;
  try {
    scaled = scalePosterImage(image);
    // The full-size snapshot is not needed once the small copy exists: free it before the encode.
    if (scaled) image.dispose();
    base64 = (scaled ?? image).encodeToBase64(ImageFormat.PNG, 100);
  } finally {
    if (scaled) scaled.dispose();
    else image.dispose();
  }
  if (!base64) throw new Error('The poster could not be turned into a picture.');

  const dir = new Directory(Paths.cache, POSTER_DIR_NAME);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  emptyFolder(dir);

  const file = new File(dir, fileName);
  file.create({ overwrite: true });
  file.write(base64, { encoding: 'base64' });

  try {
    await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: title });
  } finally {
    if (Platform.OS === 'ios') {
      try {
        file.delete();
      } catch {
        // Already gone.
      }
    }
  }
  return 'shared';
}
