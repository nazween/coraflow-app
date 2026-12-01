/**
 * What is kept on the phone, and how it goes away.
 *
 * Downloads live only in `<cache>/downloads/`. Each one is deleted as soon as the share sheet is done (on Android
 * after a short grace period, see download.ts), the leftovers of an earlier run are deleted before the next
 * download, and `clearDownloads()` deletes the whole folder. Sign-out, "End shift" and every wipe call it
 * (`registerDownloadsWipe`).
 *
 * Photos and documents the person picked are copies in the cache folder too, in the folders the Expo pickers use
 * (`ImagePicker`, `ImageManipulator`, `DocumentPicker`). The wipe deletes those folders whole, so a copy left over
 * from an earlier run of the app goes as well. A screen deletes one copy once it is uploaded (`discardPicked`).
 */
import { nativeFs, type FilesFs } from './fs';
import { joinUri } from './names';

/** The name under which the shell registers the wipe hook. */
export const DOWNLOADS_WIPE_HOOK = 'downloads';

/**
 * Downloads that are still being fetched or shared, with the function that cancels them. They keep their name
 * through a wipe: the native layer may still write to the file, so no other download may be given the same URI
 * until the download's own clean-up has run.
 */
const running = new Map<string, (() => void) | undefined>();
/** Finished downloads waiting for their delayed delete, with its timer. A wipe deletes them and forgets them. */
const waiting = new Map<string, ReturnType<typeof setTimeout>>();
const picked = new Set<string>();
/** Raised by every wipe. A download that started in an earlier epoch is thrown away instead of being shared. */
let epoch = 0;

export function currentEpoch(): number {
  return epoch;
}

/**
 * Reserves a file name inside the downloads folder while the download runs. `cancel` stops the transfer; the wipe
 * calls it. The name stays reserved until `releaseDownload` or `removeDownload`.
 */
export function reserveDownload(uri: string, cancel?: () => void): void {
  running.set(uri, cancel);
}

export function releaseDownload(uri: string): void {
  running.delete(uri);
}

/** The file names that are reserved, so that two downloads of `report.pdf` get different names. */
export function reservedNames(): string[] {
  return [...running.keys(), ...waiting.keys()].map((uri) => uri.slice(uri.lastIndexOf('/') + 1));
}

function isReserved(uri: string): boolean {
  return running.has(uri) || waiting.has(uri);
}

/**
 * Deletes a finished download now, or after `delayMs`. The delay exists for Android: the chooser reports "done"
 * when it closes, and the app that was picked may still be reading the file. If the timer never fires (the app is
 * closed first), the next download's prune or the next wipe removes the file.
 */
export function removeDownload(uri: string, delayMs: number, fs: FilesFs = nativeFs): void {
  running.delete(uri);
  const earlier = waiting.get(uri);
  if (earlier !== undefined) clearTimeout(earlier);
  waiting.delete(uri);
  if (delayMs <= 0) {
    fs.removeFile(uri);
    return;
  }
  const timer = setTimeout(() => {
    // A wipe in between cancelled this timer; this check only guards against a replaced entry.
    if (waiting.get(uri) !== timer) return;
    waiting.delete(uri);
    fs.removeFile(uri);
  }, delayMs);
  waiting.set(uri, timer);
}

/** Deletes every file in the downloads folder that no running or waiting download owns. Never throws. */
export function pruneDownloads(fs: FilesFs = nativeFs): void {
  try {
    const dir = fs.downloadsDir();
    for (const name of fs.list(dir)) {
      const uri = joinUri(dir, name);
      if (!isReserved(uri)) fs.removeFile(uri);
    }
  } catch {
    // Listing failed: the next download or wipe tries again.
  }
}

/** Remembers a picked copy so that `discardPicked` and the wipe know it. Called by pickImage and pickDocument. */
export function trackPicked(uri: string): void {
  picked.add(uri);
}

/** Deletes a picked copy (for example after its upload) and forgets it. Never throws. */
export function discardPicked(uri: string, fs: FilesFs = nativeFs): void {
  picked.delete(uri);
  try {
    if (fs.isCacheUri(uri)) fs.removeFile(uri);
  } catch {
    // Already gone.
  }
}

/**
 * The sign-out wipe: cancels running downloads (they discard their file instead of sharing it), stops the delayed
 * deletes, deletes the downloads folder, the picker folders and every picked copy this run remembers. Synchronous,
 * never throws.
 *
 * A running download keeps its name reserved until its own clean-up runs, so the next person's download of the same
 * name is numbered and never shares a URI that the old transfer may still write to.
 */
export function clearDownloads(fs: FilesFs = nativeFs): void {
  epoch += 1;
  for (const cancel of [...running.values()]) {
    try {
      cancel?.();
    } catch {
      // The transfer may have finished already.
    }
  }
  for (const timer of waiting.values()) clearTimeout(timer);
  waiting.clear();

  const dirs: string[] = [];
  try {
    dirs.push(fs.downloadsDir());
  } catch {
    // No cache directory: nothing to delete.
  }
  try {
    dirs.push(...fs.pickerDirs());
  } catch {
    // Same.
  }
  for (const dir of dirs) {
    try {
      fs.removeDir(dir);
    } catch {
      // Best effort: a file that cannot be deleted now is pruned by the next download or the next wipe.
    }
  }
  for (const uri of [...picked]) discardPicked(uri, fs);
}

/**
 * Adds the wipe to the shell's wipe registry. Pass `registerWipeHook` from `@/lib/storage`:
 *
 *   registerDownloadsWipe(registerWipeHook);
 *
 * The registry is a parameter so that this folder does not import storage. Returns the function that removes the
 * registration.
 */
export function registerDownloadsWipe(register: (name: string, hook: () => void) => () => void): () => void {
  return register(DOWNLOADS_WIPE_HOOK, () => clearDownloads());
}
