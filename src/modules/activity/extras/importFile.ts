/**
 * Choosing the file of an import: which files the server takes, and the check that runs on the phone before anything is
 * uploaded (the server refuses another kind of file and anything above 20 MB).
 */
import { DOCUMENT_TYPES, discardPicked, formatBytes, isCanceled, isPicked, pickDocument, type PickedFile } from '@/lib/files';

/** The server takes up to 20480 KB, which is 20 MiB. */
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024;

/** The endings of the files the server reads: CSV and Excel (and plain text, which it reads as CSV). */
export const IMPORT_EXTENSIONS = ['csv', 'txt', 'xlsx', 'xls'] as const;

export const WRONG_TYPE_MESSAGE = "That isn't a CSV or Excel file. Choose a .csv, .xlsx or .xls file.";

/** The sentence for a file above the limit. */
export function tooLargeMessage(size: number): string {
  return `That file is too large (${formatBytes(size)}). The limit is ${formatBytes(IMPORT_MAX_BYTES)}. Choose a smaller one.`;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).trim().toLowerCase();
}

/** The sentence that says why this file cannot be imported, or null when it can. */
export function importFileProblem(file: Pick<PickedFile, 'name' | 'size'>): string | null {
  if (!(IMPORT_EXTENSIONS as readonly string[]).includes(extensionOf(file.name))) return WRONG_TYPE_MESSAGE;
  if (file.size > IMPORT_MAX_BYTES) return tooLargeMessage(file.size);
  return null;
}

/** What choosing a file gave: the file, nothing (the person closed the picker), or the sentence that says why not. */
export type ChosenFile = { file: PickedFile } | { canceled: true } | { problem: string };

/**
 * Opens the file picker for CSV and Excel files and checks what was chosen. The picker already refuses a file above the limit
 * (it throws, and says so); the type is checked here, because a phone's picker may offer every file. A refused copy is deleted.
 */
export async function chooseImportFile(): Promise<ChosenFile> {
  let picked;
  try {
    picked = await pickDocument({ types: DOCUMENT_TYPES.spreadsheet, maxBytes: IMPORT_MAX_BYTES });
  } catch (error) {
    const message = (error as { message?: unknown } | null)?.message;
    return { problem: typeof message === 'string' && message.trim() !== '' ? message : "We couldn't open the file picker. Try again." };
  }
  if (isCanceled(picked) || !isPicked(picked)) return { canceled: true };
  const problem = importFileProblem(picked);
  if (problem !== null) {
    discardPicked(picked.uri);
    return { problem };
  }
  return { file: picked };
}
