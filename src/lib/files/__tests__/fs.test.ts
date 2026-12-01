/**
 * The real adapter (nativeFs) against a small virtual expo-file-system, so the folder, listing, delete and
 * download calls are checked without a phone. The other tests in this folder use an in-memory FilesFs instead.
 */
import { FileError } from '../types';
import { DOWNLOADS_DIR_NAME, nativeFs, PICKER_DIR_NAMES } from '../fs';

const mockDisk = new Map<string, string>();
const mockDirs = new Set<string>();

jest.mock('expo-file-system', () => {
  const norm = (parts: unknown[]) => {
    const joined = parts.map((part) => (typeof part === 'string' ? part : String((part as { uri: string }).uri))).join('/');
    const split = /^([a-z][a-z0-9+.-]*:\/\/\/?)(.*)$/i.exec(joined);
    return split ? split[1] + split[2].replace(/\/{2,}/g, '/') : joined.replace(/\/{2,}/g, '/');
  };
  class MockFile {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = norm(parts);
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    get size() {
      return (mockDisk.get(this.uri) ?? '').length;
    }
    get name() {
      return this.uri.split('/').pop() ?? '';
    }
    async text() {
      return mockDisk.get(this.uri) ?? '';
    }
    delete() {
      if (!mockDisk.has(this.uri)) throw new Error('missing');
      mockDisk.delete(this.uri);
    }
  }
  class MockDirectory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = norm(parts).replace(/\/+$/, '');
    }
    get exists() {
      return mockDirs.has(this.uri);
    }
    get name() {
      return this.uri.split('/').pop() ?? '';
    }
    create() {
      mockDirs.add(this.uri);
    }
    list() {
      const prefix = `${this.uri}/`;
      return [...mockDisk.keys()].filter((uri) => uri.startsWith(prefix)).map((uri) => new MockFile(uri));
    }
    delete() {
      for (const uri of [...mockDisk.keys()]) if (uri.startsWith(`${this.uri}/`)) mockDisk.delete(uri);
      mockDirs.delete(this.uri);
    }
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { cache: new MockDirectory('file:///mock/cache/') } };
});

const mockCreate = jest.fn();
jest.mock('expo-file-system/legacy', () => ({
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  createDownloadResumable: (...args: unknown[]) => mockCreate(...args),
}));

const DIR = 'file:///mock/cache/downloads';

beforeEach(() => {
  mockDisk.clear();
  mockDirs.clear();
});

describe('nativeFs folders and files', () => {
  it('keeps downloads in a folder of the cache directory', () => {
    expect(DOWNLOADS_DIR_NAME).toBe('downloads');
    expect(nativeFs.downloadsDir()).toBe(DIR);
    expect(nativeFs.isCacheUri(`${DIR}/a.pdf`)).toBe(true);
    expect(nativeFs.isCacheUri('file:///mock/document/a.pdf')).toBe(false);
    expect(nativeFs.isCacheUri('content://media/42')).toBe(false);
  });

  it('names the picker folders of the cache directory', () => {
    expect(PICKER_DIR_NAMES).toEqual(['ImagePicker', 'ImageManipulator', 'DocumentPicker']);
    expect(nativeFs.pickerDirs()).toEqual([
      'file:///mock/cache/ImagePicker',
      'file:///mock/cache/ImageManipulator',
      'file:///mock/cache/DocumentPicker',
    ]);
  });

  it('creates the folder once and lists its file names', () => {
    expect(nativeFs.list(DIR)).toEqual([]);
    nativeFs.ensureDir(DIR);
    nativeFs.ensureDir(DIR);
    expect(mockDirs.has(DIR)).toBe(true);
    mockDisk.set(`${DIR}/a.pdf`, 'aaa');
    expect(nativeFs.list(DIR)).toEqual(['a.pdf']);
  });

  it('reads size, existence and small text, and refuses a text above the limit', async () => {
    mockDisk.set(`${DIR}/a.pdf`, '{"x":1}');
    expect(nativeFs.exists(`${DIR}/a.pdf`)).toBe(true);
    expect(nativeFs.exists(`${DIR}/none.pdf`)).toBe(false);
    expect(nativeFs.size(`${DIR}/a.pdf`)).toBe(7);
    expect(nativeFs.size(`${DIR}/none.pdf`)).toBeNull();
    await expect(nativeFs.readText(`${DIR}/a.pdf`, 100)).resolves.toBe('{"x":1}');
    await expect(nativeFs.readText(`${DIR}/a.pdf`, 3)).resolves.toBeNull();
    await expect(nativeFs.readText(`${DIR}/none.pdf`, 100)).resolves.toBeNull();
  });

  it('removes a file or a folder and never throws for one that is gone', () => {
    nativeFs.ensureDir(DIR);
    mockDisk.set(`${DIR}/a.pdf`, 'aaa');
    mockDisk.set(`${DIR}/b.pdf`, 'bbb');
    nativeFs.removeFile(`${DIR}/a.pdf`);
    expect(() => nativeFs.removeFile(`${DIR}/a.pdf`)).not.toThrow();
    expect(mockDisk.has(`${DIR}/a.pdf`)).toBe(false);
    nativeFs.removeDir(DIR);
    expect(() => nativeFs.removeDir(DIR)).not.toThrow();
    expect(mockDisk.size).toBe(0);
    expect(mockDirs.has(DIR)).toBe(false);
  });
});

describe('nativeFs.download', () => {
  function fakeTask(result: unknown) {
    const task = {
      downloadAsync: jest.fn(async () => result),
      cancelAsync: jest.fn(async () => undefined),
    };
    mockCreate.mockReturnValue(task);
    return task;
  }

  it('downloads with the headers in a foreground session and returns the status and headers', async () => {
    fakeTask({ uri: `${DIR}/a.pdf`, status: 200, headers: { 'content-type': 'application/pdf' }, mimeType: null });
    const answer = await nativeFs.download({
      url: 'https://portal.example.test/api/v1/x',
      uri: `${DIR}/a.pdf`,
      headers: { Authorization: 'Bearer tok' },
    });
    expect(answer).toEqual({ status: 200, headers: { 'content-type': 'application/pdf' } });
    expect(mockCreate).toHaveBeenCalledWith(
      'https://portal.example.test/api/v1/x',
      `${DIR}/a.pdf`,
      { headers: { Authorization: 'Bearer tok' }, sessionType: 1 },
      undefined,
    );
  });

  it('resolves with the status of a refused request instead of throwing', async () => {
    fakeTask({ uri: `${DIR}/a.pdf`, status: 403, headers: {}, mimeType: null });
    const answer = await nativeFs.download({ url: 'https://portal.example.test/x', uri: `${DIR}/a.pdf`, headers: {} });
    expect(answer.status).toBe(403);
  });

  it('maps the progress callback', async () => {
    fakeTask({ status: 200, headers: {} });
    const onProgress = jest.fn();
    await nativeFs.download({ url: 'https://portal.example.test/x', uri: `${DIR}/a.pdf`, headers: {}, onProgress });
    const callback = mockCreate.mock.calls[0][3] as (data: unknown) => void;
    callback({ totalBytesWritten: 30, totalBytesExpectedToWrite: 100 });
    expect(onProgress).toHaveBeenCalledWith({ bytesWritten: 30, totalBytes: 100 });
  });

  it('cancels the native task when the signal fires, and rejects as aborted', async () => {
    const controller = new AbortController();
    const task = fakeTask(undefined);
    task.downloadAsync.mockImplementation(async () => {
      controller.abort();
      return undefined;
    });
    const promise = nativeFs.download({
      url: 'https://portal.example.test/x',
      uri: `${DIR}/a.pdf`,
      headers: {},
      signal: controller.signal,
    });
    await expect(promise).rejects.toMatchObject({ code: 'aborted' });
    await expect(promise).rejects.toBeInstanceOf(FileError);
    expect(task.cancelAsync).toHaveBeenCalledTimes(1);
  });

  it('lets a transport failure through', async () => {
    const task = fakeTask(undefined);
    task.downloadAsync.mockRejectedValue(new Error('The Internet connection appears to be offline.'));
    await expect(
      nativeFs.download({ url: 'https://portal.example.test/x', uri: `${DIR}/a.pdf`, headers: {} }),
    ).rejects.toThrow('offline');
  });
});
