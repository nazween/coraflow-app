/**
 * Files: authenticated downloads with the share sheet, photo and document picking, upload form parts.
 * Every module that exports a PDF, XLSX or CSV, or uploads a photo, uses these. See README.md.
 *
 * Does not import `@/lib/api` or the auth core. The token is an argument, and the one thing that needs the shell
 * (sign out on a 401) is a hook set with configureFiles.
 */
export { appendFile, toFormFile } from './form';
export type { FormFileSource } from './form';

export { clearDownloads, discardPicked, DOWNLOADS_WIPE_HOOK, pruneDownloads, registerDownloadsWipe } from './cleanup';

export { configureFiles, downloadAndShare, resolveDownloadUrl } from './download';
export type {
  DownloadAndShareOptions,
  DownloadAndShareResult,
  DownloadProgress,
  FilesConfig,
  TokenSource,
} from './download';

export { DEFAULT_MAX_EDGE, DEFAULT_QUALITY, DOCUMENT_TYPES, pickDocument, pickImage } from './pick';
export type { PickDocumentOptions, PickImageOptions } from './pick';

export { formatBytes, sanitizeFileName } from './names';

export { FileError, isCanceled, isDenied, isPicked } from './types';
export type {
  FileErrorInit,
  FormFile,
  PickCanceled,
  PickDenied,
  PickDocumentResult,
  PickedFile,
  PickedImage,
  PickImageResult,
} from './types';
