/**
 * Turns the strokes of a signature into the PNG the server takes.
 *
 * The portal accepts only a PNG data URL ("data:image/png;base64,..."), at most 204 800 bytes once decoded and at most
 * 3000 x 1500 pixels (SignatureStore.php), and trims the empty margin itself. So the picture drawn here is black ink on a
 * transparent background, cropped to the ink plus a small margin, at most 1200 pixels wide and 1500 high, and it is drawn
 * smaller and smaller until the PNG fits the byte limit.
 *
 * The strokes are redrawn from their points on an off-screen Skia surface. The themed pad on the screen is never
 * photographed: in dark mode its ink is white, and the server wants black.
 */
import { ImageFormat, PaintStyle, Skia, StrokeCap, StrokeJoin } from '@shopify/react-native-skia';

/** One touch position, in points from the top left corner of the pad. */
export interface SignaturePoint {
  x: number;
  y: number;
}

/** A line drawn from a finger down to a finger up. */
export type SignatureStroke = readonly SignaturePoint[];

export const SIGNATURE_DATA_URL_PREFIX = 'data:image/png;base64,';
/** The widest picture sent. */
export const SIGNATURE_MAX_WIDTH = 1200;
/** The tallest picture sent (the server refuses more than 1500). */
export const SIGNATURE_MAX_HEIGHT = 1500;
/** The most bytes a PNG may have once decoded: the server's `signature_max_bytes`. */
export const SIGNATURE_MAX_BYTES = 204_800;
/** The first picture is drawn at this many pixels per point of the pad (a sharp picture for a PDF), or less when the limits ask. */
export const SIGNATURE_TARGET_SCALE = 3;
/** Each retry draws the picture this much smaller. */
export const SIGNATURE_SHRINK = 0.8;
/** Below this many pixels of width a signature cannot be read any more, so the export stops shrinking and fails. */
export const SIGNATURE_MIN_WIDTH = 120;
/** Empty margin around the ink, in points. */
export const SIGNATURE_MARGIN = 4;

/** Thrown when a signature cannot be made small enough, however far it is shrunk. A person can only draw it simpler. */
export class SignatureTooLargeError extends Error {
  constructor() {
    super('That signature is too detailed to send. Clear it and sign again with fewer lines.');
    this.name = 'SignatureTooLargeError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * An SVG path for one stroke: straight for two points, and a smooth curve through the middles of the segments for more (the
 * line a finger leaves is made of short straight pieces, which a plain polyline would show as corners). A stroke of one point
 * is a dot, drawn as a line of almost no length with round caps. `scale`, `dx` and `dy` move and enlarge the points, which is how
 * the same stroke is drawn on the screen and in the picture.
 */
export function strokePath(points: SignatureStroke, scale = 1, dx = 0, dy = 0): string {
  if (points.length === 0) return '';
  const at = (p: SignaturePoint) => `${round2((p.x + dx) * scale)} ${round2((p.y + dy) * scale)}`;
  const first = points[0];
  if (points.length === 1) {
    return `M${at(first)}L${at({ x: first.x + 0.01, y: first.y })}`;
  }
  if (points.length === 2) return `M${at(first)}L${at(points[1])}`;
  let d = `M${at(first)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const here = points[i];
    const next = points[i + 1];
    d += `Q${at(here)} ${at({ x: (here.x + next.x) / 2, y: (here.y + next.y) / 2 })}`;
  }
  return `${d}L${at(points[points.length - 1])}`;
}

export interface InkBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box around all the ink, `strokeWidth / 2` and the margin included, or null when there are no points. */
export function inkBounds(strokes: readonly SignatureStroke[], strokeWidth: number, margin = SIGNATURE_MARGIN): InkBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const p of stroke) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return null;
  const pad = strokeWidth / 2 + margin;
  return { x: minX - pad, y: minY - pad, width: maxX - minX + 2 * pad, height: maxY - minY + 2 * pad };
}

/** The bytes a base64 text decodes to, without decoding it. */
export function base64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

export interface ExportOptions {
  /** The width of the line on the pad, in points. */
  strokeWidth: number;
  /** Test seam: the pixels per point of the first picture. Default `SIGNATURE_TARGET_SCALE`. */
  targetScale?: number;
}

/** Draws the strokes at `scale` pixels per point and returns the PNG as base64, or null when no surface could be made. */
function draw(strokes: readonly SignatureStroke[], bounds: InkBounds, strokeWidth: number, scale: number): string | null {
  // A scale worked out from the limits can land a hair above them in floating point: hold the picture to them.
  const width = Math.min(SIGNATURE_MAX_WIDTH, Math.max(1, Math.ceil(bounds.width * scale)));
  const height = Math.min(SIGNATURE_MAX_HEIGHT, Math.max(1, Math.ceil(bounds.height * scale)));
  // A GPU surface where there is one, the CPU one otherwise: both draw the same picture.
  const surface = Skia.Surface.MakeOffscreen(width, height) ?? Skia.Surface.Make(width, height);
  if (!surface) return null;
  try {
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color('#00000000'));
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeCap(StrokeCap.Round);
    paint.setStrokeJoin(StrokeJoin.Round);
    paint.setStrokeWidth(strokeWidth * scale);
    paint.setColor(Skia.Color('#000000'));
    for (const stroke of strokes) {
      const path = Skia.Path.MakeFromSVGString(strokePath(stroke, scale, -bounds.x, -bounds.y));
      if (path) canvas.drawPath(path, paint);
    }
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      return image.encodeToBase64(ImageFormat.PNG, 100);
    } finally {
      image.dispose?.();
    }
  } finally {
    surface.dispose?.();
  }
}

/**
 * The signature as a PNG data URL, or null when nothing was drawn. The picture is cropped to the ink, drawn black on a
 * transparent background, and kept within 1200 x 1500 pixels and 204 800 bytes by drawing it 20 % smaller until it fits.
 * Throws a SignatureTooLargeError when even the smallest readable size is too big, and a plain Error when the phone cannot
 * make a drawing surface.
 */
export function exportSignature(strokes: readonly SignatureStroke[], options: ExportOptions): string | null {
  const bounds = inkBounds(strokes, options.strokeWidth);
  if (!bounds) return null;

  const fitScale = Math.min(SIGNATURE_MAX_WIDTH / bounds.width, SIGNATURE_MAX_HEIGHT / bounds.height);
  let scale = Math.min(options.targetScale ?? SIGNATURE_TARGET_SCALE, fitScale);

  for (;;) {
    const base64 = draw(strokes, bounds, options.strokeWidth, scale);
    // An empty encode is no picture either: the server would refuse "data:image/png;base64," as not a PNG.
    if (base64 === null || base64 === '') throw new Error('This phone could not draw the signature. Try again.');
    if (base64Bytes(base64) <= SIGNATURE_MAX_BYTES) return `${SIGNATURE_DATA_URL_PREFIX}${base64}`;
    scale *= SIGNATURE_SHRINK;
    if (bounds.width * scale < SIGNATURE_MIN_WIDTH) throw new SignatureTooLargeError();
  }
}
