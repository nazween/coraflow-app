import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { ImageFormat, Skia, makeImageFromView } from '@shopify/react-native-skia';

import { POSTER_DIR_NAME, POSTER_PIXEL_WIDTH, sharePoster } from '../posterShare';

// The Skia calls are the native things the poster needs: they are replaced here, and the flow around them is what is tested.
jest.mock('@shopify/react-native-skia', () => ({
  makeImageFromView: jest.fn(),
  ImageFormat: { JPEG: 3, PNG: 4, WEBP: 6 },
  Skia: {
    Surface: { MakeOffscreen: jest.fn(), Make: jest.fn() },
    Paint: jest.fn(() => ({ setAntiAlias: jest.fn() })),
    XYWHRect: jest.fn((x: number, y: number, width: number, height: number) => ({ x, y, width, height })),
  },
}));

// A file system that records what the code does to it. The app's own mock in jest.setup.ts keeps no record.
const mockLog: string[] = [];
const mockWrites: { uri: string; content: unknown; options: unknown }[] = [];
const mockStale: { name: string; delete: jest.Mock }[] = [];

jest.mock('expo-file-system', () => {
  const join = (...parts: unknown[]) =>
    parts
      .map((part, index) => {
        const text = typeof part === 'string' ? part : String((part as { uri?: string })?.uri ?? '');
        return index === 0 ? text.replace(/\/+$/, '') : text.replace(/^\/+|\/+$/g, '');
      })
      .join('/');
  class MockDirectory {
    uri: string;
    exists = false;
    constructor(...parts: unknown[]) {
      this.uri = join(...parts);
    }
    create(options: unknown) {
      mockLog.push(`mkdir ${this.uri} ${JSON.stringify(options)}`);
      this.exists = true;
    }
    list() {
      return mockStale;
    }
  }
  class MockFile {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(...parts);
    }
    create(options: unknown) {
      mockLog.push(`create ${this.uri} ${JSON.stringify(options)}`);
    }
    write(content: unknown, options: unknown) {
      mockLog.push(`write ${this.uri}`);
      mockWrites.push({ uri: this.uri, content, options });
    }
    delete() {
      mockLog.push(`delete ${this.uri}`);
    }
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { cache: new MockDirectory('file:///mock/cache/') } };
});

const view = { current: {} };
// The snapshot of a 1080 point poster on a 3x phone: 3240 pixels wide.
const image = { width: jest.fn(() => 3240), height: jest.fn(() => 6000), encodeToBase64: jest.fn(() => 'RlVMTA=='), dispose: jest.fn() };
// The same poster drawn down to 1080 pixels wide.
const scaled = { encodeToBase64: jest.fn(() => 'UE5HREFUQQ=='), dispose: jest.fn() };
const canvas = { drawImageRectCubic: jest.fn() };
const surface = { getCanvas: jest.fn(() => canvas), flush: jest.fn(), makeImageSnapshot: jest.fn(() => scaled), dispose: jest.fn() };
const makeOffscreen = Skia.Surface.MakeOffscreen as unknown as jest.Mock;
const makeRaster = Skia.Surface.Make as unknown as jest.Mock;

const makeImage = makeImageFromView as unknown as jest.Mock;
let shareAsync: jest.Mock;
let isAvailable: jest.Mock;

beforeEach(() => {
  mockLog.length = 0;
  mockWrites.length = 0;
  mockStale.length = 0;
  image.width.mockReset().mockReturnValue(3240);
  image.height.mockReset().mockReturnValue(6000);
  image.encodeToBase64.mockClear().mockReturnValue('RlVMTA==');
  image.dispose.mockClear();
  scaled.encodeToBase64.mockClear().mockReturnValue('UE5HREFUQQ==');
  scaled.dispose.mockClear();
  canvas.drawImageRectCubic.mockClear();
  surface.flush.mockClear();
  surface.dispose.mockClear();
  surface.makeImageSnapshot.mockClear();
  makeOffscreen.mockReset().mockReturnValue(surface);
  makeRaster.mockReset().mockReturnValue(surface);
  makeImage.mockReset().mockResolvedValue(image);
  shareAsync = Sharing.shareAsync as unknown as jest.Mock;
  isAvailable = Sharing.isAvailableAsync as unknown as jest.Mock;
  shareAsync.mockReset().mockResolvedValue(undefined);
  isAvailable.mockReset().mockResolvedValue(true);
});

describe('sharePoster', () => {
  it('takes the picture of the view, writes it as a PNG in the cache folder and opens the share sheet', async () => {
    const result = await sharePoster(view, 'national-league-fixtures.png', 'Match fixtures');

    expect(result).toBe('shared');
    expect(makeImage).toHaveBeenCalledWith(view);
    expect(scaled.encodeToBase64).toHaveBeenCalledWith(ImageFormat.PNG, 100);
    expect(image.encodeToBase64).not.toHaveBeenCalled();
    const uri = `file:///mock/cache/${POSTER_DIR_NAME}/national-league-fixtures.png`;
    expect(mockWrites).toEqual([{ uri, content: 'UE5HREFUQQ==', options: { encoding: 'base64' } }]);
    expect(shareAsync).toHaveBeenCalledWith(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Match fixtures' });
  });

  it('works in this order: the picture, the file, then the sheet; and frees the picture', async () => {
    await sharePoster(view, 'poster.png', 'Poster');
    const order = [
      ['make', makeImage.mock.invocationCallOrder[0]],
      ['scale', canvas.drawImageRectCubic.mock.invocationCallOrder[0]],
      ['free snapshot', image.dispose.mock.invocationCallOrder[0]],
      ['encode', scaled.encodeToBase64.mock.invocationCallOrder[0]],
      ['free scaled', scaled.dispose.mock.invocationCallOrder[0]],
      ['share', shareAsync.mock.invocationCallOrder[0]],
    ] as const;
    const names = ['make', 'scale', 'free snapshot', 'encode', 'free scaled', 'share'];
    expect(order.map(([name]) => name)).toEqual(names);
    expect([...order].sort((a, b) => a[1] - b[1]).map(([name]) => name)).toEqual(names);
    expect(mockLog.findIndex((line) => line.startsWith('write'))).toBeGreaterThan(mockLog.findIndex((line) => line.startsWith('create')));
  });

  it('makes the poster folder when it is missing, and empties it of the posters of earlier runs', async () => {
    const old = { name: 'national-league-knockout.png', delete: jest.fn() };
    const busy = { name: 'busy.png', delete: jest.fn(() => { throw new Error('in use'); }) };
    mockStale.push(old, busy);

    await expect(sharePoster(view, 'poster.png', 'Poster')).resolves.toBe('shared');

    expect(mockLog[0]).toContain(`mkdir file:///mock/cache/${POSTER_DIR_NAME}`);
    expect(mockLog[0]).toContain('"intermediates":true');
    expect(old.delete).toHaveBeenCalledTimes(1);
    // A file that cannot be deleted does not stop the poster.
    expect(busy.delete).toHaveBeenCalledTimes(1);
    expect(shareAsync).toHaveBeenCalledTimes(1);
  });

  it('overwrites a file of the same name', async () => {
    await sharePoster(view, 'poster.png', 'Poster');
    expect(mockLog.find((line) => line.startsWith('create'))).toContain('"overwrite":true');
  });

  it('deletes the file once the share sheet has closed on iOS', async () => {
    const original = Platform.OS;
    Platform.OS = 'ios';
    try {
      await sharePoster(view, 'poster.png', 'Poster');
      expect(mockLog[mockLog.length - 1]).toBe(`delete file:///mock/cache/${POSTER_DIR_NAME}/poster.png`);
    } finally {
      Platform.OS = original;
    }
  });

  it('leaves the file for the chosen app to read on Android, and the next poster clears it', async () => {
    const original = Platform.OS;
    Platform.OS = 'android';
    try {
      await sharePoster(view, 'poster.png', 'Poster');
      expect(mockLog.some((line) => line.startsWith('delete'))).toBe(false);
    } finally {
      Platform.OS = original;
    }
  });

  it('says "unavailable" and draws nothing when the phone has no share sheet', async () => {
    isAvailable.mockResolvedValue(false);

    await expect(sharePoster(view, 'poster.png', 'Poster')).resolves.toBe('unavailable');

    expect(makeImage).not.toHaveBeenCalled();
    expect(mockWrites).toEqual([]);
    expect(shareAsync).not.toHaveBeenCalled();
  });

  it('rejects when the view cannot be drawn, and writes nothing', async () => {
    makeImage.mockResolvedValue(null);
    await expect(sharePoster(view, 'poster.png', 'Poster')).rejects.toThrow(/could not be drawn/);
    expect(mockWrites).toEqual([]);
    expect(shareAsync).not.toHaveBeenCalled();

    makeImage.mockRejectedValue(new Error('Invalid view tag'));
    await expect(sharePoster(view, 'poster.png', 'Poster')).rejects.toThrow('Invalid view tag');
  });

  it('rejects when the picture cannot be turned into a file, and still frees it', async () => {
    scaled.encodeToBase64.mockReturnValue('');
    await expect(sharePoster(view, 'poster.png', 'Poster')).rejects.toThrow(/picture/);
    expect(image.dispose).toHaveBeenCalledTimes(1);
    expect(scaled.dispose).toHaveBeenCalledTimes(1);
    expect(shareAsync).not.toHaveBeenCalled();
  });

  it('draws the snapshot down to 1080 pixels wide, keeping its shape, and encodes that copy', async () => {
    await sharePoster(view, 'poster.png', 'Poster');

    expect(POSTER_PIXEL_WIDTH).toBe(1080);
    // 3240 x 6000 at 1080 wide is 1080 x 2000.
    expect(makeOffscreen).toHaveBeenCalledWith(1080, 2000);
    expect(makeRaster).not.toHaveBeenCalled();
    const [drawn, src, dest] = canvas.drawImageRectCubic.mock.calls[0];
    expect(drawn).toBe(image);
    expect(src).toEqual({ x: 0, y: 0, width: 3240, height: 6000 });
    expect(dest).toEqual({ x: 0, y: 0, width: 1080, height: 2000 });
    expect(surface.flush).toHaveBeenCalledTimes(1);
    expect(surface.dispose).toHaveBeenCalledTimes(1);
    expect(mockWrites[0].content).toBe('UE5HREFUQQ==');
    expect(image.dispose).toHaveBeenCalledTimes(1);
    expect(scaled.dispose).toHaveBeenCalledTimes(1);
  });

  it('uses a CPU surface when no GPU surface can be made', async () => {
    makeOffscreen.mockReturnValue(null);
    await sharePoster(view, 'poster.png', 'Poster');
    expect(makeRaster).toHaveBeenCalledWith(1080, 2000);
    expect(scaled.encodeToBase64).toHaveBeenCalledTimes(1);
  });

  it('encodes the snapshot as it is when it is already 1080 pixels wide, or no surface can be made', async () => {
    image.width.mockReturnValue(1080);
    image.height.mockReturnValue(2000);
    await sharePoster(view, 'poster.png', 'Poster');
    expect(makeOffscreen).not.toHaveBeenCalled();
    expect(image.encodeToBase64).toHaveBeenCalledWith(ImageFormat.PNG, 100);
    expect(image.dispose).toHaveBeenCalledTimes(1);

    image.width.mockReturnValue(3240);
    image.height.mockReturnValue(6000);
    image.encodeToBase64.mockClear();
    image.dispose.mockClear();
    makeOffscreen.mockReturnValue(null);
    makeRaster.mockReturnValue(null);
    await sharePoster(view, 'poster.png', 'Poster');
    expect(image.encodeToBase64).toHaveBeenCalledTimes(1);
    expect(image.dispose).toHaveBeenCalledTimes(1);
    expect(scaled.encodeToBase64).not.toHaveBeenCalled();
  });

  it('lets a failing share sheet reject, after cleaning up on iOS', async () => {
    const original = Platform.OS;
    Platform.OS = 'ios';
    shareAsync.mockRejectedValue(new Error('No sheet'));
    try {
      await expect(sharePoster(view, 'poster.png', 'Poster')).rejects.toThrow('No sheet');
      expect(mockLog[mockLog.length - 1]).toContain('delete');
    } finally {
      Platform.OS = original;
    }
  });
});
