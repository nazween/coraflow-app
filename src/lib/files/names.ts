/**
 * Pure helpers for file names, MIME types and URIs. No native code, so they run the same everywhere.
 */

const MAX_BASE_LENGTH = 80;
const MAX_EXTENSION_LENGTH = 10;
const EXTENSION_PATTERN = new RegExp(`\\.([A-Za-z0-9]{1,${MAX_EXTENSION_LENGTH}})$`);

/** Extension (without the dot) to MIME type. The first extension listed for a type is the one added to a bare name. */
const TYPES: readonly (readonly [ext: string, mime: string])[] = [
  ['pdf', 'application/pdf'],
  ['csv', 'text/csv'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['xls', 'application/vnd.ms-excel'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['doc', 'application/msword'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['heic', 'image/heic'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['txt', 'text/plain'],
  ['json', 'application/json'],
  ['zip', 'application/zip'],
];

/** iOS uniform type identifiers for the share sheet; a type that is not listed is shared without one. */
const UTIS: Readonly<Record<string, string>> = {
  'application/pdf': 'com.adobe.pdf',
  'text/csv': 'public.comma-separated-values-text',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'org.openxmlformats.spreadsheetml.sheet',
  'application/vnd.ms-excel': 'com.microsoft.excel.xls',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'org.openxmlformats.wordprocessingml.document',
  'application/msword': 'com.microsoft.word.doc',
  'image/jpeg': 'public.jpeg',
  'image/png': 'public.png',
  'text/plain': 'public.plain-text',
  'application/zip': 'public.zip-archive',
};

/** `text/csv; charset=utf-8` to `text/csv`. */
function bareMime(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

export function mimeForName(name: string): string | null {
  const match = EXTENSION_PATTERN.exec(name);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return TYPES.find(([known]) => known === ext)?.[1] ?? null;
}

export function extensionForMime(mime: string): string | null {
  const bare = bareMime(mime);
  return TYPES.find(([, known]) => known === bare)?.[0] ?? null;
}

export function utiForMime(mime: string): string | undefined {
  return UTIS[bareMime(mime)];
}

export interface SanitizeOptions {
  /** Added as the extension when the name has none and the type is known. */
  mime?: string;
  /** Used when nothing of the name survives. Default `download`. */
  fallback?: string;
}

/**
 * A name that is safe on iOS and Android and cannot leave its folder: the last path segment only, letters,
 * digits, dot, underscore and hyphen, accents removed, no leading dot, at most 80 characters before the
 * extension. Names in other scripts lose their letters and fall back to `fallback`.
 */
export function sanitizeFileName(name: string | null | undefined, options: SanitizeOptions = {}): string {
  const fallback = options.fallback ?? 'download';
  const segments = String(name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[\\/]/);
  const cleaned = (segments[segments.length - 1] ?? '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/-{2,}/g, '-');

  const extMatch = EXTENSION_PATTERN.exec(cleaned);
  const rawBase = extMatch ? cleaned.slice(0, extMatch.index) : cleaned;
  let ext = extMatch ? extMatch[1].toLowerCase() : '';
  const base = rawBase.replace(/^[._-]+|[._-]+$/g, '').slice(0, MAX_BASE_LENGTH).replace(/[._-]+$/g, '');

  if (ext === '' && options.mime) ext = extensionForMime(options.mime) ?? '';
  const stem = base === '' ? fallback : base;
  return ext === '' ? stem : `${stem}.${ext}`;
}

/** `report.pdf` becomes `report-2.pdf`, `report-3.pdf`, ... until it is not in `taken` (compared without case). */
export function uniqueFileName(name: string, taken: Iterable<string>): string {
  const used = new Set<string>();
  for (const entry of taken) used.add(entry.toLowerCase());
  if (!used.has(name.toLowerCase())) return name;

  const dot = name.lastIndexOf('.');
  const hasExt = dot > 0;
  const stem = hasExt ? name.slice(0, dot) : name;
  const ext = hasExt ? name.slice(dot) : '';
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = `${stem}-${n}${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem}-${Date.now()}${ext}`;
}

/** Joins a folder URI and a file name with exactly one slash. */
export function joinUri(directory: string, name: string): string {
  return `${directory.replace(/\/+$/, '')}/${name}`;
}

/** `812 KB`, `3.4 MB`: for messages that tell the person how large a file is. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
