/**
 * The upload form. React Native's FormData does not take a Blob for a file: it takes the object
 * `{uri, name, type}` and streams the file from disk. toFormFile builds that object from what pickImage,
 * pickDocument or the image picker return; appendFile adds it to a FormData.
 *
 *   const form = new FormData();
 *   appendFile(form, 'photo', picked);
 *   form.append('inspection_id', String(id));
 *   await api.upload('/inspections/photos', form, { idempotencyKey });
 */
import { mimeForName, sanitizeFileName } from './names';
import { FileError, type FormFile } from './types';

/** Anything with a URI: a PickedImage, a PickedFile, or a raw asset of expo-image-picker or expo-document-picker. */
export interface FormFileSource {
  uri: string;
  name?: string | null;
  /** expo-image-picker's name for the file. */
  fileName?: string | null;
  /** A MIME type. (expo-image-picker's `type` is `image` or `video`: it is ignored unless it holds a slash.) */
  type?: string | null;
  mimeType?: string | null;
}

function invalidFile(): FileError {
  return new FileError({ status: 0, code: 'invalid_file', message: "We couldn't read that file. Choose it again." });
}

function normaliseUri(raw: string): string {
  const uri = typeof raw === 'string' ? raw.trim() : '';
  if (uri.startsWith('/') && !uri.startsWith('//')) return `file://${uri}`;
  // file://, content:// (Android) and ph:// (iOS photo library) are read by React Native; a web URL is not a file.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(uri) && !/^https?:\/\//i.test(uri)) return uri;
  throw invalidFile();
}

function mimeOf(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^[^/\s]+\/[^/\s]+$/.test(value.trim()) ? value.trim() : null;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The `{uri, name, type}` object FormData needs on React Native. Throws a FileError (`invalid_file`) for a URI it cannot use. */
export function toFormFile(source: FormFileSource): FormFile {
  const uri = normaliseUri(source.uri);
  const lastSegment = decodeSegment(uri.slice(uri.lastIndexOf('/') + 1).split(/[?#]/)[0]);
  const rawName = source.name || source.fileName || lastSegment;
  const reported = mimeOf(source.mimeType) ?? mimeOf(source.type);
  const name = sanitizeFileName(rawName, { mime: reported ?? undefined, fallback: 'file' });
  return { uri, name, type: reported ?? mimeForName(name) ?? 'application/octet-stream' };
}

/** Adds the file to the form under `field`. */
export function appendFile(form: FormData, field: string, source: FormFileSource): void {
  form.append(field, toFormFile(source) as unknown as Blob);
}
