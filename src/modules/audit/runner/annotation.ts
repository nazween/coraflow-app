/**
 * Marking a photo with a red marker (task C-APP-AUD-02; acceptance 6): the paths of the marker lines, and the picture the
 * website's `save_annotated_photo` gets: the photo with the lines on it, as base64 JPEG (no `data:` prefix).
 *
 * The lines are drawn on the screen with Skia (`components/PhotoAnnotator`). For the picture, the photo is read again from
 * its address (with the person's bearer when it is on the portal, which serves files to signed-in people only), drawn with
 * the lines into an off-screen Skia surface at most 1600 pixels on its long edge (the size the phone's own photos have), and
 * encoded as JPEG.
 */
import { ImageFormat, PaintStyle, Skia, StrokeCap, StrokeJoin } from '@shopify/react-native-skia';

import { portalImageSource } from '@/lib/api';

export interface MarkerPoint {
  x: number;
  y: number;
}

/** One line of the marker: the points the finger went through, in the coordinates of the photo on the screen. */
export type MarkerStroke = MarkerPoint[];

/** The width of the marker line on the screen, in points. */
export const MARKER_WIDTH = 4;

/** The marker's red (the app's danger red), the same in light and dark: it must read on the photo. */
export const MARKER_COLOR = '#D92D20';

/** The most pixels of the long edge of the picture that is sent. */
export const ANNOTATED_MAX_EDGE = 1600;

export const ANNOTATED_QUALITY = 85;

export const PHOTO_LOAD_FAILED_MESSAGE = "We couldn't read that photo. Try again.";

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * The SVG path of one line: straight for two points, a smooth curve through the middles of the segments for more. A line
 * of one point is a dot. `scale`, `dx` and `dy` move and enlarge the points from the screen to the picture.
 */
export function markerPath(points: MarkerStroke, scale = 1, dx = 0, dy = 0): string {
  if (points.length === 0) return '';
  const at = (point: MarkerPoint): string => `${round2((point.x + dx) * scale)} ${round2((point.y + dy) * scale)}`;
  const first = points[0];
  if (points.length === 1) return `M${at(first)}L${at({ x: first.x + 0.01, y: first.y })}`;
  if (points.length === 2) return `M${at(first)}L${at(points[1])}`;
  let d = `M${at(first)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const here = points[i];
    const next = points[i + 1];
    if (!here || !next) continue;
    d += `Q${at(here)} ${at({ x: (here.x + next.x) / 2, y: (here.y + next.y) / 2 })}`;
  }
  const last = points[points.length - 1];
  return last ? `${d}L${at(last)}` : d;
}

/** Where the photo lies inside the frame that shows it ("contain": centred, as large as fits). */
export function containedFrame(frame: { width: number; height: number }, image: { width: number; height: number }): { scale: number; dx: number; dy: number } {
  const scale = Math.min(frame.width / image.width, frame.height / image.height);
  return { scale, dx: (frame.width - image.width * scale) / 2, dy: (frame.height - image.height * scale) / 2 };
}

/**
 * The picture the server gets: base64 JPEG of the photo with the marker lines on it. `strokes` are in the coordinates of
 * the frame the photo is shown in (`view`), and `image` is the photo's own size in pixels.
 */
export async function renderAnnotated(
  uri: string,
  strokes: readonly MarkerStroke[],
  view: { width: number; height: number },
  image: { width: number; height: number },
): Promise<string> {
  // The photo's address may be a path on the portal (`audit/photos/...`): the shared helper makes it absolute and adds the bearer.
  const from = await portalImageSource(uri);
  if (from === null) throw new Error(PHOTO_LOAD_FAILED_MESSAGE);
  const response = await fetch(from.uri, from.headers ? { headers: from.headers } : undefined);
  if (!response.ok) throw new Error(PHOTO_LOAD_FAILED_MESSAGE);
  const source = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(new Uint8Array(await response.arrayBuffer())));
  if (!source) throw new Error(PHOTO_LOAD_FAILED_MESSAGE);
  try {
    const sourceWidth = source.width();
    const sourceHeight = source.height();
    if (sourceWidth < 1 || sourceHeight < 1) throw new Error(PHOTO_LOAD_FAILED_MESSAGE);
    // The photo may not be the size the view reported (another copy is served): scale from what was read.
    const shown = containedFrame(view, image);
    const shrink = Math.min(1, ANNOTATED_MAX_EDGE / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * shrink));
    const height = Math.max(1, Math.round(sourceHeight * shrink));
    const surface = Skia.Surface.MakeOffscreen(width, height) ?? Skia.Surface.Make(width, height);
    if (!surface) throw new Error(PHOTO_LOAD_FAILED_MESSAGE);
    try {
      const canvas = surface.getCanvas();
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      canvas.drawImageRect(source, Skia.XYWHRect(0, 0, sourceWidth, sourceHeight), Skia.XYWHRect(0, 0, width, height), paint);
      // From the screen to the picture: take off the frame's offset, undo its scale, apply the photo's.
      const toPicture = (sourceWidth / image.width) * shrink;
      const scale = toPicture / shown.scale;
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeCap(StrokeCap.Round);
      paint.setStrokeJoin(StrokeJoin.Round);
      paint.setStrokeWidth(MARKER_WIDTH * scale);
      paint.setColor(Skia.Color(MARKER_COLOR));
      for (const stroke of strokes) {
        const path = Skia.Path.MakeFromSVGString(markerPath(stroke, scale, -shown.dx, -shown.dy));
        if (path) canvas.drawPath(path, paint);
      }
      surface.flush();
      const picture = surface.makeImageSnapshot();
      try {
        return picture.encodeToBase64(ImageFormat.JPEG, ANNOTATED_QUALITY);
      } finally {
        picture.dispose?.();
      }
    } finally {
      surface.dispose?.();
    }
  } finally {
    source.dispose?.();
  }
}
