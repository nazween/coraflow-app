/**
 * The export draws with Skia. Skia's real surfaces need a phone, so this file replaces them with a recorder whose "PNG" gets
 * larger with the number of pixels, the way a real one does. What is tested is what we decide: the crop, the scale, the
 * transparent background, the black ink, and shrinking until the picture fits the server's limits.
 */
import {
  SIGNATURE_DATA_URL_PREFIX,
  SIGNATURE_MAX_BYTES,
  SIGNATURE_MAX_HEIGHT,
  SIGNATURE_MAX_WIDTH,
  SignatureTooLargeError,
  base64Bytes,
  exportSignature,
  inkBounds,
  strokePath,
  type SignatureStroke,
} from '../signatureExport';

interface Drawn {
  width: number;
  height: number;
  cleared: unknown;
  paths: string[];
  inkColor: unknown;
  strokeWidth: number;
  disposed: boolean;
}

const mockDrawn: Drawn[] = [];
/** Bytes of "PNG" per pixel. A signature on a transparent background is mostly empty, so real ones are far below 1. */
let mockBytesPerPixel = 0.05;
let mockNoSurface = false;

jest.mock('@shopify/react-native-skia', () => {
  const makeSurface = (width: number, height: number) => {
    if (mockNoSurface) return null;
    const drawn: Drawn = { width, height, cleared: null, paths: [], inkColor: null, strokeWidth: 0, disposed: false };
    mockDrawn.push(drawn);
    return {
      getCanvas: () => ({
        clear: (color: unknown) => {
          drawn.cleared = color;
        },
        drawPath: (path: { svg: string }, paint: { color: unknown; width: number }) => {
          drawn.paths.push(path.svg);
          drawn.inkColor = paint.color;
          drawn.strokeWidth = paint.width;
        },
      }),
      flush: () => undefined,
      makeImageSnapshot: () => ({
        encodeToBase64: (format: number) => {
          expect(format).toBe(4);
          // Every 4 base64 characters hold 3 bytes.
          const bytes = Math.round(width * height * mockBytesPerPixel);
          return 'A'.repeat(Math.ceil((bytes * 4) / 3));
        },
        dispose: () => undefined,
      }),
      dispose: () => {
        drawn.disposed = true;
      },
    };
  };
  return {
    ImageFormat: { PNG: 4 },
    PaintStyle: { Stroke: 1 },
    StrokeCap: { Round: 1 },
    StrokeJoin: { Round: 1 },
    Skia: {
      Surface: { MakeOffscreen: makeSurface, Make: makeSurface },
      Color: (value: string) => `color(${value})`,
      Path: { MakeFromSVGString: (svg: string) => ({ svg }) },
      Paint: () => {
        const paint = { color: null as unknown, width: 0 } as Record<string, unknown> & { color: unknown; width: number };
        return Object.assign(paint, {
          setAntiAlias: () => undefined,
          setStyle: () => undefined,
          setStrokeCap: () => undefined,
          setStrokeJoin: () => undefined,
          setStrokeWidth: (w: number) => {
            paint.width = w;
          },
          setColor: (c: unknown) => {
            paint.color = c;
          },
        });
      },
    },
  };
});

beforeEach(() => {
  mockDrawn.length = 0;
  mockBytesPerPixel = 0.05;
  mockNoSurface = false;
});

const line = (from: [number, number], to: [number, number], steps = 12): SignatureStroke =>
  Array.from({ length: steps + 1 }, (_, i) => ({
    x: from[0] + ((to[0] - from[0]) * i) / steps,
    y: from[1] + ((to[1] - from[1]) * i) / steps,
  }));

const bytesOf = (dataUrl: string) => base64Bytes(dataUrl.slice(SIGNATURE_DATA_URL_PREFIX.length));

describe('strokePath', () => {
  it('is empty for no points, a dot for one, a line for two', () => {
    expect(strokePath([])).toBe('');
    expect(strokePath([{ x: 5, y: 6 }])).toBe('M5 6L5.01 6');
    expect(strokePath([{ x: 1, y: 2 }, { x: 3, y: 4 }])).toBe('M1 2L3 4');
  });

  it('curves through the middles of the segments for three or more', () => {
    const d = strokePath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
    expect(d).toBe('M0 0Q10 0 10 5L10 10');
  });

  it('moves and enlarges the points', () => {
    expect(strokePath([{ x: 10, y: 10 }, { x: 20, y: 30 }], 2, -10, -10)).toBe('M0 0L20 40');
  });
});

describe('inkBounds', () => {
  it('is null without ink', () => {
    expect(inkBounds([], 3)).toBeNull();
    expect(inkBounds([[]], 3)).toBeNull();
  });

  it('wraps the ink with half the line width and the margin', () => {
    expect(inkBounds([[{ x: 10, y: 20 }, { x: 110, y: 70 }]], 4, 4)).toEqual({ x: 4, y: 14, width: 112, height: 62 });
  });
});

describe('base64Bytes', () => {
  it('counts what the text decodes to, padding included', () => {
    expect(base64Bytes('')).toBe(0);
    expect(base64Bytes('TWFu')).toBe(3);
    expect(base64Bytes('TWE=')).toBe(2);
    expect(base64Bytes('TQ==')).toBe(1);
  });
});

describe('exportSignature', () => {
  it('gives null when nothing was drawn', () => {
    expect(exportSignature([], { strokeWidth: 3 })).toBeNull();
    expect(mockDrawn).toHaveLength(0);
  });

  it('returns a PNG data URL', () => {
    const url = exportSignature([line([10, 10], [200, 90])], { strokeWidth: 3 });
    expect(url).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
  });

  it('draws black ink on a transparent background, never the colour of the screen', () => {
    exportSignature([line([10, 10], [200, 90])], { strokeWidth: 3 });
    const [picture] = mockDrawn;
    expect(picture.cleared).toBe('color(#00000000)');
    expect(picture.inkColor).toBe('color(#000000)');
  });

  it('crops to the ink and draws at three pixels to the point', () => {
    exportSignature([line([10, 10], [210, 60])], { strokeWidth: 3 });
    const [picture] = mockDrawn;
    // The ink is 200 x 50 points; the line width (3) and the margin (4) add 11 points on each axis.
    expect(picture.width).toBe(Math.ceil(211 * 3));
    expect(picture.height).toBe(Math.ceil(61 * 3));
    // The line is drawn as wide as on the screen, enlarged the same way.
    expect(picture.strokeWidth).toBe(9);
    // The first point starts at the margin (5.5 points: half the line and 4 more), not at its place on the pad.
    expect(picture.paths[0]).toMatch(/^M16\.5 16\.5/);
  });

  it('draws a picture for each stroke', () => {
    exportSignature([line([10, 10], [60, 10]), line([10, 40], [60, 40]), [{ x: 30, y: 25 }]], { strokeWidth: 3 });
    expect(mockDrawn[0].paths).toHaveLength(3);
  });

  it('never makes a picture wider than 1200 or taller than 1500 pixels', () => {
    // A very wide pad: 900 points across would be 2700 pixels at three to the point.
    exportSignature([line([0, 0], [900, 100])], { strokeWidth: 3 });
    expect(mockDrawn[0].width).toBeLessThanOrEqual(SIGNATURE_MAX_WIDTH);
    expect(mockDrawn[0].width).toBe(SIGNATURE_MAX_WIDTH);

    mockDrawn.length = 0;
    // A very tall one.
    exportSignature([line([0, 0], [60, 900])], { strokeWidth: 3 });
    expect(mockDrawn[0].height).toBeLessThanOrEqual(SIGNATURE_MAX_HEIGHT);
  });

  describe('the size cap', () => {
    it('draws the picture smaller until the PNG is at most 204 800 bytes', () => {
      // Dense enough that the first picture is too big: 0.5 bytes a pixel on about 700 x 300 pixels is 100 KB, so make it denser.
      mockBytesPerPixel = 1.2;
      const url = exportSignature([line([0, 0], [300, 100])], { strokeWidth: 3 });
      expect(url).not.toBeNull();
      expect(bytesOf(url as string)).toBeLessThanOrEqual(SIGNATURE_MAX_BYTES);

      // It took more than one try, each smaller than the one before, and every surface was released.
      expect(mockDrawn.length).toBeGreaterThan(1);
      for (let i = 1; i < mockDrawn.length; i += 1) {
        expect(mockDrawn[i].width).toBeLessThan(mockDrawn[i - 1].width);
        expect(mockDrawn[i].height).toBeLessThanOrEqual(mockDrawn[i - 1].height);
      }
      expect(mockDrawn.every((picture) => picture.disposed)).toBe(true);
      // The first one really was too big, so the cap did something.
      expect(Math.round(mockDrawn[0].width * mockDrawn[0].height * mockBytesPerPixel)).toBeGreaterThan(SIGNATURE_MAX_BYTES);
      // The line shrinks with the picture, so the signature keeps its look.
      expect(mockDrawn[mockDrawn.length - 1].strokeWidth).toBeLessThan(mockDrawn[0].strokeWidth);
    });

    it('stops at the first picture that fits', () => {
      mockBytesPerPixel = 0.1;
      const url = exportSignature([line([0, 0], [300, 100])], { strokeWidth: 3 });
      expect(mockDrawn).toHaveLength(1);
      expect(bytesOf(url as string)).toBeLessThanOrEqual(SIGNATURE_MAX_BYTES);
    });

    it('accepts a picture of exactly 204 800 bytes and refuses one byte more', () => {
      // 200 x 100 points of ink at 1 pixel to the point is 20 000 pixels; 10.24 bytes a pixel is 204 800 bytes.
      mockBytesPerPixel = SIGNATURE_MAX_BYTES / (Math.ceil(211 * 1) * Math.ceil(111 * 1));
      const exact = exportSignature([line([10, 10], [210, 110])], { strokeWidth: 3, targetScale: 1 });
      expect(mockDrawn).toHaveLength(1);
      expect(bytesOf(exact as string)).toBeLessThanOrEqual(SIGNATURE_MAX_BYTES);

      mockDrawn.length = 0;
      mockBytesPerPixel *= 1.0005;
      exportSignature([line([10, 10], [210, 110])], { strokeWidth: 3, targetScale: 1 });
      expect(mockDrawn.length).toBeGreaterThan(1);
    });

    it('gives up with a sentence a person can act on when it can never fit', () => {
      // Even the smallest readable picture (about 125 x 45 pixels) is above the limit at this density.
      mockBytesPerPixel = 60;
      expect(() => exportSignature([line([0, 0], [300, 100])], { strokeWidth: 3 })).toThrow(SignatureTooLargeError);
      expect(() => exportSignature([line([0, 0], [300, 100])], { strokeWidth: 3 })).toThrow(/sign again/);
      // It stopped before the picture was too small to read.
      for (const picture of mockDrawn) expect(picture.width).toBeGreaterThanOrEqual(100);
      expect(mockDrawn.every((picture) => picture.disposed)).toBe(true);
    });
  });

  it('says so when the phone cannot make a drawing surface', () => {
    mockNoSurface = true;
    expect(() => exportSignature([line([0, 0], [100, 50])], { strokeWidth: 3 })).toThrow(/could not draw/);
  });

  it('says so too when the picture comes back empty, rather than hand out "data:image/png;base64," as a signature', () => {
    mockBytesPerPixel = 0;
    expect(() => exportSignature([line([0, 0], [100, 50])], { strokeWidth: 3 })).toThrow(/could not draw/);
  });
});
