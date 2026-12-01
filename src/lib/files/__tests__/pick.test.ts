import { ImageManipulator } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { clearDownloads } from '../cleanup';
import { DOCUMENT_TYPES, pickDocument, pickImage, resizeFor, type PickDeps } from '../pick';
import { createMemoryFs, MEMORY_CACHE, type MemoryFs } from '../testing/memoryFs';
import { FileError, isCanceled, isDenied, isPicked } from '../types';

const GRANTED = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' };
const ORIGINAL = `${MEMORY_CACHE}ImagePicker/original-0001.heic`;
const SHRUNK = `${MEMORY_CACHE}ImageManipulator/shrunk-0001.jpg`;

let fs: MemoryFs;
let imagePicker: {
  requestCameraPermissionsAsync: jest.Mock;
  launchCameraAsync: jest.Mock;
  launchImageLibraryAsync: jest.Mock;
};
let manipulations: { uri: string; resize?: unknown; save?: unknown }[];
let manipulated: { uri: string; width: number; height: number }[];
let manipulator: { manipulate: jest.Mock };

function asset(overrides: Record<string, unknown> = {}) {
  return { uri: ORIGINAL, width: 4000, height: 3000, fileName: 'IMG_0001.HEIC', type: 'image', ...overrides };
}

function pickedAsset(overrides: Record<string, unknown> = {}) {
  return { canceled: false, assets: [asset(overrides)] };
}

function deps(): PickDeps {
  return { imagePicker, manipulator, fs } as unknown as PickDeps;
}

beforeEach(() => {
  fs = createMemoryFs();
  fs.files.set(ORIGINAL, 'o'.repeat(5000));
  fs.files.set(SHRUNK, 's'.repeat(400));
  imagePicker = {
    requestCameraPermissionsAsync: jest.fn(async () => GRANTED),
    launchCameraAsync: jest.fn(async () => pickedAsset()),
    launchImageLibraryAsync: jest.fn(async () => pickedAsset()),
  };
  manipulations = [];
  manipulated = [{ uri: SHRUNK, width: 1600, height: 1200 }];
  manipulator = {
    manipulate: jest.fn((uri: string) => {
      const call: { uri: string; resize?: unknown; save?: unknown } = { uri };
      manipulations.push(call);
      const index = manipulations.length - 1;
      const context: { resize: jest.Mock; renderAsync: jest.Mock } = {
        resize: jest.fn((size: unknown) => {
          call.resize = size;
          return context;
        }),
        renderAsync: jest.fn(async () => ({
          saveAsync: jest.fn(async (options: unknown) => {
            call.save = options;
            return manipulated[Math.min(index, manipulated.length - 1)];
          }),
        })),
      };
      return context;
    }),
  };
});

afterEach(() => {
  clearDownloads(fs);
});

describe('resizeFor', () => {
  it('shrinks the longest edge and leaves the other to the library', () => {
    expect(resizeFor(4000, 3000, 1600)).toEqual({ width: 1600 });
    expect(resizeFor(3000, 4000, 1600)).toEqual({ height: 1600 });
    expect(resizeFor(3000, 3000, 1600)).toEqual({ width: 1600 });
  });

  it('never enlarges, and does nothing when the size is unknown', () => {
    expect(resizeFor(1600, 900, 1600)).toBeNull();
    expect(resizeFor(800, 600, 1600)).toBeNull();
    expect(resizeFor(0, 0, 1600)).toBeNull();
    expect(resizeFor(Number.NaN, 900, 1600)).toBeNull();
  });
});

describe('pickImage', () => {
  it('chooses from the library without asking for a permission, then shrinks to 1600 px at JPEG 0.8', async () => {
    const result = await pickImage({ source: 'library' }, deps());

    expect(imagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(imagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsEditing: false,
      allowsMultipleSelection: false,
      quality: 1,
    });
    expect(manipulations).toEqual([{ uri: ORIGINAL, resize: { width: 1600 }, save: { compress: 0.8, format: 'jpeg' } }]);
    expect(result).toEqual({
      uri: SHRUNK,
      name: 'IMG_0001.jpg',
      type: 'image/jpeg',
      width: 1600,
      height: 1200,
      size: 400,
    });
    expect(isPicked(result)).toBe(true);
  });

  it('resizes a portrait photo by its height', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValue(pickedAsset({ width: 3000, height: 4000 }));
    manipulated = [{ uri: SHRUNK, width: 1200, height: 1600 }];
    await pickImage({ source: 'library' }, deps());
    expect(manipulations[0].resize).toEqual({ height: 1600 });
  });

  it('still re-encodes a small picture but does not enlarge it', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValue(pickedAsset({ width: 800, height: 600 }));
    manipulated = [{ uri: SHRUNK, width: 800, height: 600 }];
    const result = await pickImage({ source: 'library' }, deps());
    expect(manipulations).toHaveLength(1);
    expect(manipulations[0].resize).toBeUndefined();
    expect(manipulations[0].save).toEqual({ compress: 0.8, format: 'jpeg' });
    expect(result).toMatchObject({ width: 800, height: 600 });
  });

  it('uses the max edge and quality it is given', async () => {
    manipulated = [{ uri: SHRUNK, width: 800, height: 600 }];
    await pickImage({ source: 'library', maxEdge: 800, quality: 0.6 }, deps());
    expect(manipulations[0].resize).toEqual({ width: 800 });
    expect(manipulations[0].save).toEqual({ compress: 0.6, format: 'jpeg' });
  });

  it('falls back to the defaults for a nonsense max edge or quality, and caps the quality at 1', async () => {
    await pickImage({ source: 'library', maxEdge: 0, quality: Number.NaN }, deps());
    expect(manipulations[0].resize).toEqual({ width: 1600 });
    expect(manipulations[0].save).toEqual({ compress: 0.8, format: 'jpeg' });

    manipulations.length = 0;
    await pickImage({ source: 'library', maxEdge: -5, quality: 7 }, deps());
    expect(manipulations[0].resize).toEqual({ width: 1600 });
    expect(manipulations[0].save).toEqual({ compress: 1, format: 'jpeg' });
  });

  it('looks at the picture that came out when the picker did not report a size', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValue(pickedAsset({ width: 0, height: 0 }));
    const big = `${MEMORY_CACHE}ImageManipulator/big.jpg`;
    fs.files.set(big, 'b'.repeat(900));
    manipulated = [
      { uri: big, width: 3000, height: 2000 },
      { uri: SHRUNK, width: 1600, height: 1067 },
    ];
    const result = await pickImage({ source: 'library' }, deps());
    expect(manipulations).toHaveLength(2);
    expect(manipulations[0].resize).toBeUndefined();
    expect(manipulations[1]).toMatchObject({ uri: big, resize: { width: 1600 } });
    expect(result).toMatchObject({ uri: SHRUNK, width: 1600, height: 1067 });
    expect(fs.files.has(big)).toBe(false);
  });

  describe('camera', () => {
    it('asks for the permission, then opens the camera', async () => {
      const result = await pickImage({ source: 'camera' }, deps());
      expect(imagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
      expect(imagePicker.launchCameraAsync).toHaveBeenCalledTimes(1);
      expect(imagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
      expect(isPicked(result)).toBe(true);
    });

    it('returns {denied: true} instead of throwing when the permission is refused', async () => {
      imagePicker.requestCameraPermissionsAsync.mockResolvedValue({ ...GRANTED, status: 'denied', granted: false, canAskAgain: false });
      const result = await pickImage({ source: 'camera' }, deps());
      expect(result).toEqual({ denied: true, permission: 'camera', canAskAgain: false });
      expect(isDenied(result)).toBe(true);
      expect(imagePicker.launchCameraAsync).not.toHaveBeenCalled();
    });

    it('says when the system will still ask again', async () => {
      imagePicker.requestCameraPermissionsAsync.mockResolvedValue({ ...GRANTED, status: 'denied', granted: false });
      expect(await pickImage({ source: 'camera' }, deps())).toMatchObject({ denied: true, canAskAgain: true });
    });

    it('throws picker_failed when the permission request itself fails', async () => {
      imagePicker.requestCameraPermissionsAsync.mockRejectedValue(new Error('native detail'));
      await expect(pickImage({ source: 'camera' }, deps())).rejects.toMatchObject({ code: 'picker_failed' });
    });
  });

  describe('when the picker does not give a picture', () => {
    it('returns {canceled: true} when the person closes it', async () => {
      imagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: null });
      const result = await pickImage({ source: 'library' }, deps());
      expect(result).toEqual({ canceled: true });
      expect(isCanceled(result)).toBe(true);
      expect(manipulator.manipulate).not.toHaveBeenCalled();
    });

    it('treats an empty list as canceled', async () => {
      imagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [] });
      expect(await pickImage({ source: 'library' }, deps())).toEqual({ canceled: true });
    });

    it('returns {denied: true} when opening the library fails because of a permission', async () => {
      imagePicker.launchImageLibraryAsync.mockRejectedValue(Object.assign(new Error('x'), { code: 'E_MISSING_PERMISSION' }));
      expect(await pickImage({ source: 'library' }, deps())).toEqual({ denied: true, permission: 'library', canAskAgain: false });
      imagePicker.launchImageLibraryAsync.mockRejectedValue(new Error('Permission to access the library was denied'));
      expect(await pickImage({ source: 'library' }, deps())).toMatchObject({ denied: true, permission: 'library' });
    });

    it('throws picker_failed, with a sentence for the person, for any other failure', async () => {
      imagePicker.launchImageLibraryAsync.mockRejectedValue(new Error('Native crash at 0xdeadbeef'));
      const error = await pickImage({ source: 'library' }, deps()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(FileError);
      expect(error).toMatchObject({ code: 'picker_failed', message: "We couldn't open your photos. Try again." });
    });
  });

  describe('the byte limit', () => {
    it('rejects a file above the limit with the size and the limit in the message, and deletes it', async () => {
      fs.files.set(SHRUNK, 's'.repeat(3 * 1024 * 1024));
      const error = await pickImage({ source: 'library', maxBytes: 2 * 1024 * 1024 }, deps()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(FileError);
      expect(error).toMatchObject({
        code: 'file_too_large',
        status: 0,
        message: 'That picture is too large (3.0 MB). The limit is 2.0 MB. Choose a smaller one.',
      });
      expect((error as FileError).isTooLarge()).toBe(true);
      expect(fs.files.has(SHRUNK)).toBe(false);
      expect(fs.files.has(ORIGINAL)).toBe(false);
    });

    it('uses the sentence the screen gives', async () => {
      fs.files.set(SHRUNK, 's'.repeat(3000));
      await expect(
        pickImage({ source: 'library', maxBytes: 1000, tooLargeMessage: 'That picture is too large. Choose a smaller one.' }, deps()),
      ).rejects.toMatchObject({ message: 'That picture is too large. Choose a smaller one.' });
    });

    it('accepts a file exactly at the limit', async () => {
      const result = await pickImage({ source: 'library', maxBytes: 400 }, deps());
      expect(isPicked(result)).toBe(true);
    });
  });

  describe('files the picker and the manipulator leave behind', () => {
    it('deletes the picker copy once the shrunk file exists, and keeps the shrunk file', async () => {
      await pickImage({ source: 'library' }, deps());
      expect(fs.files.has(ORIGINAL)).toBe(false);
      expect(fs.files.has(SHRUNK)).toBe(true);
    });

    it('never deletes a picture it does not own (a content or photo-library URI)', async () => {
      imagePicker.launchImageLibraryAsync.mockResolvedValue(pickedAsset({ uri: 'content://media/external/images/42' }));
      fs.files.set('content://media/external/images/42', 'x');
      await pickImage({ source: 'library' }, deps());
      expect(fs.files.has('content://media/external/images/42')).toBe(true);
    });

    it('deletes the picker copy when the manipulator fails, and throws picker_failed', async () => {
      manipulator.manipulate.mockImplementation(() => {
        throw new Error('native decode error');
      });
      const error = await pickImage({ source: 'library' }, deps()).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: 'picker_failed', message: "We couldn't prepare that picture. Try another one." });
      expect(fs.files.has(ORIGINAL)).toBe(false);
    });

    it('deletes the first pass output when the second pass fails', async () => {
      imagePicker.launchImageLibraryAsync.mockResolvedValue(pickedAsset({ width: 0, height: 0 }));
      const big = `${MEMORY_CACHE}ImageManipulator/big-0001.jpg`;
      fs.files.set(big, 'b'.repeat(900));
      manipulated = [{ uri: big, width: 3000, height: 2000 }];
      const original = manipulator.manipulate.getMockImplementation() as (uri: string) => unknown;
      manipulator.manipulate.mockImplementation((uri: string) => {
        if (uri === big) throw new Error('out of memory');
        return original(uri);
      });
      const error = await pickImage({ source: 'library' }, deps()).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: 'picker_failed' });
      expect(fs.files.has(big)).toBe(false);
      expect(fs.files.has(ORIGINAL)).toBe(false);
    });

    it('removes the shrunk picture with the sign-out wipe', async () => {
      await pickImage({ source: 'library' }, deps());
      expect(fs.files.has(SHRUNK)).toBe(true);
      clearDownloads(fs);
      expect(fs.files.has(SHRUNK)).toBe(false);
    });
  });

  describe('the name', () => {
    it.each([
      [undefined, 'photo.jpg'],
      [null, 'photo.jpg'],
      ['IMG 0001 (1).HEIC', 'IMG-0001-1.jpg'],
      ['../../x.png', 'x.jpg'],
      ['.heic', 'photo.jpg'],
      ['photo', 'photo.jpg'],
    ])('turns %p into %p', async (fileName, expected) => {
      imagePicker.launchImageLibraryAsync.mockResolvedValue(pickedAsset({ fileName }));
      const result = await pickImage({ source: 'library' }, deps());
      expect(result).toMatchObject({ name: expected });
    });
  });
});

describe('native memory of the manipulator', () => {
  /** A manipulator whose context and image record release(), and fail at the step the test names. */
  function releasing(failAt?: 'render' | 'save') {
    const released: string[] = [];
    const fake = {
      manipulate: jest.fn(() => {
        const context: { resize: jest.Mock; release: jest.Mock; renderAsync: jest.Mock } = {
          resize: jest.fn(() => context),
          release: jest.fn(() => released.push('context')),
          renderAsync: jest.fn(async () => {
            if (failAt === 'render') throw new Error('decode failed');
            return {
              release: jest.fn(() => released.push('image')),
              saveAsync: jest.fn(async () => {
                if (failAt === 'save') throw new Error('disk full');
                return { uri: SHRUNK, width: 1600, height: 1200 };
              }),
            };
          }),
        };
        return context;
      }),
    };
    return { fake, released };
  }

  it('releases the context and the image after saving', async () => {
    const { fake, released } = releasing();
    const result = await pickImage({ source: 'library' }, { ...deps(), manipulator: fake } as unknown as PickDeps);
    expect(isPicked(result)).toBe(true);
    expect(released.sort()).toEqual(['context', 'image']);
  });

  it('releases both when saving fails', async () => {
    const { fake, released } = releasing('save');
    await expect(pickImage({ source: 'library' }, { ...deps(), manipulator: fake } as unknown as PickDeps)).rejects.toMatchObject({
      code: 'picker_failed',
    });
    expect(released.sort()).toEqual(['context', 'image']);
  });

  it('releases the context when rendering fails', async () => {
    const { fake, released } = releasing('render');
    await expect(pickImage({ source: 'library' }, { ...deps(), manipulator: fake } as unknown as PickDeps)).rejects.toMatchObject({
      code: 'picker_failed',
    });
    expect(released).toEqual(['context']);
  });

  it('works with a manipulator that has no release()', async () => {
    // The default fake of this file, like the shared jest mock, has no release().
    expect(isPicked(await pickImage({ source: 'library' }, deps()))).toBe(true);
  });
});

describe('pickDocument', () => {
  const COPY = `${MEMORY_CACHE}DocumentPicker/copy-0001.csv`;
  let documentPicker: { getDocumentAsync: jest.Mock };

  function documentDeps(): PickDeps {
    return { documentPicker, fs } as unknown as PickDeps;
  }
  function documentResult(overrides: Record<string, unknown> = {}) {
    return {
      canceled: false,
      assets: [{ uri: COPY, name: 'staff list.csv', size: 2048, mimeType: 'text/csv', lastModified: 0, ...overrides }],
    };
  }

  beforeEach(() => {
    fs.files.set(COPY, 'c'.repeat(2048));
    documentPicker = { getDocumentAsync: jest.fn(async () => documentResult()) };
  });

  it('copies the chosen file to the cache and returns {uri, name, type, size}', async () => {
    const result = await pickDocument({ types: DOCUMENT_TYPES.spreadsheet }, documentDeps());
    expect(documentPicker.getDocumentAsync).toHaveBeenCalledWith({
      type: [...DOCUMENT_TYPES.spreadsheet],
      copyToCacheDirectory: true,
      multiple: false,
    });
    expect(result).toEqual({ uri: COPY, name: 'staff-list.csv', type: 'text/csv', size: 2048 });
  });

  it('offers any file when no types are given, and accepts one type as text', async () => {
    await pickDocument({}, documentDeps());
    expect(documentPicker.getDocumentAsync).toHaveBeenLastCalledWith(expect.objectContaining({ type: '*/*' }));
    await pickDocument({ types: 'application/pdf' }, documentDeps());
    expect(documentPicker.getDocumentAsync).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'application/pdf' }));
    await pickDocument(undefined, documentDeps());
    expect(documentPicker.getDocumentAsync).toHaveBeenLastCalledWith(expect.objectContaining({ type: '*/*' }));
  });

  it('returns {canceled: true} when the person closes the picker', async () => {
    documentPicker.getDocumentAsync.mockResolvedValue({ canceled: true, assets: null });
    expect(await pickDocument({}, documentDeps())).toEqual({ canceled: true });
  });

  it('takes the type from the extension when the system says octet-stream or nothing', async () => {
    documentPicker.getDocumentAsync.mockResolvedValue(documentResult({ name: 'list.xlsx', mimeType: 'application/octet-stream' }));
    expect(await pickDocument({}, documentDeps())).toMatchObject({
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    documentPicker.getDocumentAsync.mockResolvedValue(documentResult({ name: 'list.csv', mimeType: undefined }));
    expect(await pickDocument({}, documentDeps())).toMatchObject({ type: 'text/csv' });
    documentPicker.getDocumentAsync.mockResolvedValue(documentResult({ name: 'list.xyz', mimeType: undefined }));
    expect(await pickDocument({}, documentDeps())).toMatchObject({ type: 'application/octet-stream' });
    documentPicker.getDocumentAsync.mockResolvedValue(documentResult({ name: 'list.xyz', mimeType: 'application/octet-stream' }));
    expect(await pickDocument({}, documentDeps())).toMatchObject({ type: 'application/octet-stream' });
  });

  it('keeps the type the system reports when it is specific', async () => {
    documentPicker.getDocumentAsync.mockResolvedValue(documentResult({ mimeType: 'text/comma-separated-values' }));
    expect(await pickDocument({}, documentDeps())).toMatchObject({ type: 'text/comma-separated-values' });
  });

  it('reads the size from the file when the system does not report one', async () => {
    documentPicker.getDocumentAsync.mockResolvedValue(documentResult({ size: undefined }));
    expect(await pickDocument({}, documentDeps())).toMatchObject({ size: 2048 });
    documentPicker.getDocumentAsync.mockResolvedValue(documentResult({ size: 0 }));
    expect(await pickDocument({}, documentDeps())).toMatchObject({ size: 2048 });
  });

  it('rejects a file above the limit, deletes the copy and says the size', async () => {
    const error = await pickDocument({ maxBytes: 1024 }, documentDeps()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FileError);
    expect(error).toMatchObject({
      code: 'file_too_large',
      message: 'That file is too large (2 KB). The limit is 1 KB. Choose a smaller one.',
    });
    expect(fs.files.has(COPY)).toBe(false);
  });

  it('accepts a file at the limit', async () => {
    expect(isPicked(await pickDocument({ maxBytes: 2048 }, documentDeps()))).toBe(true);
  });

  it('throws picker_failed when the picker cannot open', async () => {
    documentPicker.getDocumentAsync.mockRejectedValue(new Error('native detail'));
    await expect(pickDocument({}, documentDeps())).rejects.toMatchObject({
      code: 'picker_failed',
      message: "We couldn't open the file picker. Try again.",
    });
  });

  it('removes the copy with the sign-out wipe', async () => {
    await pickDocument({}, documentDeps());
    clearDownloads(fs);
    expect(fs.files.has(COPY)).toBe(false);
  });
});

describe('with the shared native mocks of jest.setup (no deps passed)', () => {
  it('library: a closed picker is {canceled: true}', async () => {
    expect(await pickImage({ source: 'library' })).toEqual({ canceled: true });
  });

  it('camera: asks, is allowed, and a closed camera is {canceled: true}', async () => {
    expect(await pickImage({ source: 'camera' })).toEqual({ canceled: true });
    expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(ImagePicker.launchCameraAsync).toHaveBeenCalledTimes(1);
  });

  it('camera: a refused permission is {denied: true} through the real wiring', async () => {
    jest
      .mocked(ImagePicker.requestCameraPermissionsAsync)
      .mockResolvedValueOnce({ status: 'denied', granted: false, canAskAgain: false, expires: 'never' } as never);
    expect(await pickImage({ source: 'camera' })).toEqual({ denied: true, permission: 'camera', canAskAgain: false });
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it('shrinks through expo-image-manipulator and returns the file', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///mock/cache/ImagePicker/a.heic', width: 4000, height: 3000, fileName: 'a.heic', type: 'image' }],
    } as never);
    const result = await pickImage({ source: 'library' });
    expect(ImageManipulator.manipulate).toHaveBeenCalledWith('file:///mock/cache/ImagePicker/a.heic');
    expect(result).toMatchObject({ uri: 'file:///mock/manipulated.jpg', name: 'a.jpg', type: 'image/jpeg' });
  });

  it('document: a closed picker is {canceled: true}', async () => {
    expect(await pickDocument({ types: DOCUMENT_TYPES.pdf })).toEqual({ canceled: true });
  });
});
