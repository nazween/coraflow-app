/**
 * Picking photos and documents for an upload.
 *
 * pickImage takes a photo with the camera or chooses one from the library, shrinks it (longest edge 1600 pixels by
 * default) and re-encodes it as JPEG (quality 0.8 by default) with expo-image-manipulator, so that a phone photo of
 * several megabytes becomes a few hundred kilobytes before it is uploaded. pickDocument wraps expo-document-picker.
 *
 * What a person does is a result, not an error: closing the picker gives `{canceled: true}`, a refused permission
 * gives `{denied: true, ...}`. Only a real failure (the picker could not open, the file is above the byte limit)
 * throws a FileError, with a sentence that is safe to show.
 */
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { discardPicked, trackPicked } from './cleanup';
import { nativeFs, type FilesFs } from './fs';
import { formatBytes, mimeForName, sanitizeFileName } from './names';
import {
  FileError,
  type PickDocumentResult,
  type PickImageResult,
} from './types';

export const DEFAULT_MAX_EDGE = 1600;
export const DEFAULT_QUALITY = 0.8;

/** Ready-made `types` for pickDocument. Android reports a CSV under several names, so a list matches them all. */
export const DOCUMENT_TYPES = {
  pdf: ['application/pdf'],
  csv: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain'],
  spreadsheet: [
    'text/csv',
    'text/comma-separated-values',
    'application/csv',
    'text/plain',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  image: ['image/*'],
  any: ['*/*'],
} as const;

export interface PickImageOptions {
  source: 'camera' | 'library';
  /** Longest edge in pixels after resizing. A smaller picture is not enlarged. Default 1600. */
  maxEdge?: number;
  /** JPEG quality, above 0 and up to 1. Default 0.8. */
  quality?: number;
  /** Refuse a result larger than this many bytes (after resizing and compression). */
  maxBytes?: number;
  /** The sentence to throw when the file is above `maxBytes`. Default says the size and the limit. */
  tooLargeMessage?: string;
}

export interface PickDocumentOptions {
  /** MIME types the picker offers (see DOCUMENT_TYPES). Default: any file. */
  types?: string | readonly string[];
  maxBytes?: number;
  tooLargeMessage?: string;
}

/** Test seams: every native module the pickers use. */
export interface PickDeps {
  imagePicker?: Pick<
    typeof ImagePicker,
    'launchCameraAsync' | 'launchImageLibraryAsync' | 'requestCameraPermissionsAsync'
  >;
  documentPicker?: Pick<typeof DocumentPicker, 'getDocumentAsync'>;
  manipulator?: Pick<typeof ImageManipulator, 'manipulate'>;
  fs?: FilesFs;
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function pickerFailed(what: string): FileError {
  return new FileError({ status: 0, code: 'picker_failed', message: `We couldn't open ${what}. Try again.` });
}

function looksLikePermissionError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  const code = typeof e?.code === 'string' ? e.code : '';
  const message = typeof e?.message === 'string' ? e.message : '';
  return /permission/i.test(code) || /permission|not authori[sz]ed|denied/i.test(message);
}

/** The resize that brings the longest edge down to `maxEdge`, or null when the picture is small enough already. */
export function resizeFor(width: number, height: number, maxEdge: number): { width: number } | { height: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  if (Math.max(width, height) <= maxEdge) return null;
  return width >= height ? { width: maxEdge } : { height: maxEdge };
}

function tooLarge(size: number, maxBytes: number, noun: string, message?: string): FileError {
  return new FileError({
    status: 0,
    code: 'file_too_large',
    message:
      message ?? `That ${noun} is too large (${formatBytes(size)}). The limit is ${formatBytes(maxBytes)}. Choose a smaller one.`,
  });
}

/**
 * Camera or library, then resize and re-encode. Resolves with the file `{uri, name, type, width, height, size}`
 * (always `image/jpeg`), `{canceled: true}` or `{denied: true, permission, canAskAgain}`.
 *
 * The library needs no permission on iOS (the system photo picker) or on current Android (the Photo Picker); the
 * camera asks first. The copies the picker made are deleted once the shrunk file exists; the shrunk file is
 * deleted by `discardPicked(uri)` after its upload, or by the wipe at sign-out.
 */
export async function pickImage(options: PickImageOptions, deps: PickDeps = {}): Promise<PickImageResult> {
  const picker = deps.imagePicker ?? ImagePicker;
  const manipulator = deps.manipulator ?? ImageManipulator;
  const fs = deps.fs ?? nativeFs;
  const maxEdge = Math.round(positive(options.maxEdge, DEFAULT_MAX_EDGE));
  const quality = Math.min(1, positive(options.quality, DEFAULT_QUALITY));
  const camera = options.source === 'camera';

  if (camera) {
    let permission;
    try {
      permission = await picker.requestCameraPermissionsAsync();
    } catch {
      throw pickerFailed('the camera');
    }
    if (!permission.granted) return { denied: true, permission: 'camera', canAskAgain: permission.canAskAgain };
  }

  let picked: ImagePicker.ImagePickerResult;
  try {
    // quality 1: the picker must not compress; this function compresses once, after resizing.
    const pickerOptions: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: false,
      allowsMultipleSelection: false,
      quality: 1,
    };
    picked = camera ? await picker.launchCameraAsync(pickerOptions) : await picker.launchImageLibraryAsync(pickerOptions);
  } catch (error) {
    if (looksLikePermissionError(error)) {
      return { denied: true, permission: camera ? 'camera' : 'library', canAskAgain: false };
    }
    throw pickerFailed(camera ? 'the camera' : 'your photos');
  }
  if (picked.canceled || !picked.assets?.[0]) return { canceled: true };

  const asset = picked.assets[0];
  trackPicked(asset.uri);
  const finish = (): void => discardPicked(asset.uri, fs);

  let output: { uri: string; width: number; height: number };
  try {
    output = await render(manipulator, asset.uri, resizeFor(asset.width, asset.height, maxEdge), quality);
    // The reported size can be missing or turned (a rotated camera photo): look at what came out, once more if needed.
    if (Math.max(output.width, output.height) > maxEdge) {
      const intermediate = output;
      try {
        output = await render(manipulator, intermediate.uri, resizeFor(intermediate.width, intermediate.height, maxEdge), quality);
      } catch (error) {
        if (intermediate.uri !== asset.uri) discardPicked(intermediate.uri, fs);
        throw error;
      }
      if (intermediate.uri !== output.uri) discardPicked(intermediate.uri, fs);
    }
  } catch {
    finish();
    throw new FileError({ status: 0, code: 'picker_failed', message: "We couldn't prepare that picture. Try another one." });
  }
  if (output.uri !== asset.uri) finish();

  const size = fs.size(output.uri) ?? 0;
  if (options.maxBytes !== undefined && options.maxBytes > 0 && size > options.maxBytes) {
    discardPicked(output.uri, fs);
    throw tooLarge(size, options.maxBytes, 'picture', options.tooLargeMessage);
  }

  trackPicked(output.uri);
  const stem = (asset.fileName ?? '').replace(/\.[^./\\]*$/, '');
  return {
    uri: output.uri,
    name: sanitizeFileName(stem === '' ? 'photo.jpg' : `${stem}.jpg`, { fallback: 'photo' }),
    type: 'image/jpeg',
    width: output.width,
    height: output.height,
    size,
  };
}

/** Frees a native shared object now. Test fakes and older mocks may have no release(), so it is optional. */
function releaseNative(object: unknown): void {
  try {
    (object as { release?: () => void } | null | undefined)?.release?.();
  } catch {
    // Already released.
  }
}

/**
 * One resize and JPEG encode. The context and the rendered image hold the decoded bitmaps in native memory (about
 * 48 MB for a 12 MP photo), which the JavaScript garbage collector does not see, so both are released as soon as
 * the file is saved or the work fails, as Expo's own manipulateAsync does.
 */
async function render(
  manipulator: Pick<typeof ImageManipulator, 'manipulate'>,
  uri: string,
  resize: ReturnType<typeof resizeFor>,
  quality: number,
): Promise<{ uri: string; width: number; height: number }> {
  const context = manipulator.manipulate(uri);
  let image: Awaited<ReturnType<typeof context.renderAsync>> | undefined;
  try {
    if (resize) context.resize(resize);
    image = await context.renderAsync();
    const saved = await image.saveAsync({ compress: quality, format: SaveFormat.JPEG });
    return { uri: saved.uri, width: saved.width, height: saved.height };
  } finally {
    releaseNative(context);
    releaseNative(image);
  }
}

/**
 * Opens the system file picker and copies the chosen file into the cache folder. Resolves with
 * `{uri, name, type, size}` or `{canceled: true}`. Rejects with a FileError when the picker cannot open or the file
 * is above `maxBytes` (the copy is deleted first).
 */
export async function pickDocument(options: PickDocumentOptions = {}, deps: PickDeps = {}): Promise<PickDocumentResult> {
  const picker = deps.documentPicker ?? DocumentPicker;
  const fs = deps.fs ?? nativeFs;
  const types = options.types === undefined ? '*/*' : typeof options.types === 'string' ? options.types : [...options.types];

  let result: DocumentPicker.DocumentPickerResult;
  try {
    result = await picker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  } catch {
    throw pickerFailed('the file picker');
  }
  if (result.canceled || !result.assets?.[0]) return { canceled: true };

  const asset = result.assets[0];
  trackPicked(asset.uri);
  const name = sanitizeFileName(asset.name, { fallback: 'file' });
  const size = asset.size !== undefined && asset.size > 0 ? asset.size : (fs.size(asset.uri) ?? 0);
  if (options.maxBytes !== undefined && options.maxBytes > 0 && size > options.maxBytes) {
    discardPicked(asset.uri, fs);
    throw tooLarge(size, options.maxBytes, 'file', options.tooLargeMessage);
  }

  // Android often reports a spreadsheet as application/octet-stream: the extension is the better witness then.
  const reported = asset.mimeType && asset.mimeType !== 'application/octet-stream' ? asset.mimeType : null;
  return { uri: asset.uri, name, type: reported ?? mimeForName(name) ?? asset.mimeType ?? 'application/octet-stream', size };
}
