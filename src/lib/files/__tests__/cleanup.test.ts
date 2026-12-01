import {
  clearDownloads,
  currentEpoch,
  discardPicked,
  DOWNLOADS_WIPE_HOOK,
  pruneDownloads,
  registerDownloadsWipe,
  releaseDownload,
  removeDownload,
  reserveDownload,
  reservedNames,
  trackPicked,
} from '../cleanup';
import { createMemoryFs, MEMORY_CACHE, MEMORY_DOWNLOADS, type MemoryFs } from '../testing/memoryFs';

let fs: MemoryFs;

beforeEach(() => {
  fs = createMemoryFs();
  fs.ensureDir(MEMORY_DOWNLOADS);
});

afterEach(() => {
  clearDownloads(fs);
  jest.useRealTimers();
});

describe('clearDownloads (the sign-out wipe)', () => {
  it('deletes the whole downloads folder', () => {
    fs.files.set(`${MEMORY_DOWNLOADS}a.pdf`, 'a');
    fs.files.set(`${MEMORY_DOWNLOADS}b.xlsx`, 'b');
    fs.files.set(`${MEMORY_CACHE}other/keep.txt`, 'not ours');
    clearDownloads(fs);
    expect([...fs.files.keys()]).toEqual([`${MEMORY_CACHE}other/keep.txt`]);
    expect(fs.dirs.has(MEMORY_DOWNLOADS.replace(/\/$/, ''))).toBe(false);
  });

  it('is synchronous and never throws, even when the file system does', () => {
    const broken = createMemoryFs();
    broken.removeDir = () => {
      throw new Error('disk error');
    };
    broken.removeFile = () => {
      throw new Error('disk error');
    };
    trackPicked(`${MEMORY_CACHE}ImagePicker/x.jpg`);
    expect(() => clearDownloads(broken)).not.toThrow();
  });

  it('runs against the real adapter without a file system to hand', () => {
    expect(() => clearDownloads()).not.toThrow();
  });

  it('raises the epoch, forgets the names of finished downloads and cancels their delayed deletes', () => {
    jest.useFakeTimers();
    const before = currentEpoch();
    const uri = `${MEMORY_DOWNLOADS}a.pdf`;
    fs.files.set(uri, 'a');
    reserveDownload(uri);
    removeDownload(uri, 60_000, fs);
    clearDownloads(fs);
    expect(currentEpoch()).toBe(before + 1);
    expect(reservedNames()).toEqual([]);
    // The cancelled timer must not run later and delete a new file of the same name.
    fs.files.set(uri, 'new person');
    jest.advanceTimersByTime(61_000);
    expect(fs.files.get(uri)).toBe('new person');
  });

  it('keeps the name of a download that is still running, and cancels its transfer', () => {
    const uri = `${MEMORY_DOWNLOADS}report.pdf`;
    const cancel = jest.fn();
    reserveDownload(uri, cancel);
    clearDownloads(fs);
    expect(cancel).toHaveBeenCalledTimes(1);
    // The old transfer may still write to this URI: nobody else may be given it until its own clean-up runs.
    expect(reservedNames()).toEqual(['report.pdf']);
    removeDownload(uri, 0, fs);
    expect(reservedNames()).toEqual([]);
  });

  it('is not stopped by a cancel function that throws', () => {
    reserveDownload(`${MEMORY_DOWNLOADS}a.pdf`, () => {
      throw new Error('already finished');
    });
    const other = jest.fn();
    reserveDownload(`${MEMORY_DOWNLOADS}b.pdf`, other);
    fs.files.set(`${MEMORY_DOWNLOADS}c.pdf`, 'c');
    expect(() => clearDownloads(fs)).not.toThrow();
    expect(other).toHaveBeenCalledTimes(1);
    expect(fs.files.size).toBe(0);
    releaseDownload(`${MEMORY_DOWNLOADS}a.pdf`);
    releaseDownload(`${MEMORY_DOWNLOADS}b.pdf`);
  });

  it('deletes picked copies too', () => {
    const photo = `${MEMORY_CACHE}ImageManipulator/p.jpg`;
    fs.files.set(photo, 'p');
    trackPicked(photo);
    clearDownloads(fs);
    expect(fs.files.has(photo)).toBe(false);
  });

  it('deletes the picker folders whole, also copies this run never tracked (left by an earlier run)', () => {
    const leftovers = [
      `${MEMORY_CACHE}ImagePicker/old-1.jpg`,
      `${MEMORY_CACHE}ImageManipulator/old-2.jpg`,
      `${MEMORY_CACHE}DocumentPicker/old-3.pdf`,
      `${MEMORY_CACHE}DocumentPicker/nested/old-4.csv`,
    ];
    for (const uri of leftovers) fs.files.set(uri, 'left over');
    const untouched = [
      `${MEMORY_CACHE}other/keep.txt`,
      `${MEMORY_CACHE}ImagePickerExtra/keep.jpg`,
      `${MEMORY_CACHE}keep.jpg`,
      'file:///mock/document/ImagePicker/keep.jpg',
    ];
    for (const uri of untouched) fs.files.set(uri, 'not ours');
    clearDownloads(fs);
    expect([...fs.files.keys()].sort()).toEqual([...untouched].sort());
  });

  it('still deletes the downloads folder when the picker folders cannot be named', () => {
    fs.pickerDirs = () => {
      throw new Error('no cache directory');
    };
    fs.files.set(`${MEMORY_DOWNLOADS}a.pdf`, 'a');
    expect(() => clearDownloads(fs)).not.toThrow();
    expect(fs.files.size).toBe(0);
  });
});

describe('registerDownloadsWipe', () => {
  it('registers the wipe under its name and returns the unregister function', () => {
    const unregister = jest.fn();
    const register = jest.fn((_name: string, _hook: () => void) => unregister);
    const result = registerDownloadsWipe(register);
    expect(register).toHaveBeenCalledWith(DOWNLOADS_WIPE_HOOK, expect.any(Function));
    expect(DOWNLOADS_WIPE_HOOK).toBe('downloads');
    expect(result).toBe(unregister);
  });

  it('registers a hook that raises the epoch, as the wipe does', () => {
    let hook: () => void = () => undefined;
    registerDownloadsWipe((_name, fn) => {
      hook = fn;
      return () => undefined;
    });
    const before = currentEpoch();
    hook();
    expect(currentEpoch()).toBe(before + 1);
  });
});

describe('pruneDownloads', () => {
  it('deletes leftovers and keeps the files that a running download owns', () => {
    fs.files.set(`${MEMORY_DOWNLOADS}old.pdf`, 'old');
    fs.files.set(`${MEMORY_DOWNLOADS}running.pdf`, 'part');
    reserveDownload(`${MEMORY_DOWNLOADS}running.pdf`);
    pruneDownloads(fs);
    expect([...fs.files.keys()]).toEqual([`${MEMORY_DOWNLOADS}running.pdf`]);
    // A running reservation outlives the wipe in afterEach, so the test gives it back itself.
    releaseDownload(`${MEMORY_DOWNLOADS}running.pdf`);
  });

  it('never throws', () => {
    const broken = createMemoryFs();
    broken.list = () => {
      throw new Error('cannot list');
    };
    expect(() => pruneDownloads(broken)).not.toThrow();
  });
});

describe('removeDownload', () => {
  it('deletes at once with no delay and frees the name', () => {
    const uri = `${MEMORY_DOWNLOADS}a.pdf`;
    fs.files.set(uri, 'a');
    reserveDownload(uri);
    removeDownload(uri, 0, fs);
    expect(fs.files.has(uri)).toBe(false);
    expect(reservedNames()).toEqual([]);
  });

  it('keeps the file and the name until the delay has passed', () => {
    jest.useFakeTimers();
    const uri = `${MEMORY_DOWNLOADS}a.pdf`;
    fs.files.set(uri, 'a');
    reserveDownload(uri);
    removeDownload(uri, 5_000, fs);
    jest.advanceTimersByTime(4_999);
    expect(fs.files.has(uri)).toBe(true);
    expect(reservedNames()).toEqual(['a.pdf']);
    jest.advanceTimersByTime(2);
    expect(fs.files.has(uri)).toBe(false);
    expect(reservedNames()).toEqual([]);
  });
});

describe('discardPicked', () => {
  it('deletes a copy in the cache and forgets it', () => {
    const photo = `${MEMORY_CACHE}ImageManipulator/p.jpg`;
    fs.files.set(photo, 'p');
    trackPicked(photo);
    discardPicked(photo, fs);
    expect(fs.files.has(photo)).toBe(false);
  });

  it('leaves a file outside the cache alone', () => {
    fs.files.set('file:///mock/document/mine.jpg', 'm');
    discardPicked('file:///mock/document/mine.jpg', fs);
    expect(fs.files.has('file:///mock/document/mine.jpg')).toBe(true);
  });
});
