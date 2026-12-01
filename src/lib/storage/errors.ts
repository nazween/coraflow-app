export type StorageArea = 'secure' | 'kv' | 'wipe';
export type StorageOperation = 'read' | 'write' | 'delete' | 'serialise' | 'validate';

export interface StorageErrorInfo {
  area: StorageArea;
  operation: StorageOperation;
  /** Where in storage it happened: the first part of the key name, never a full key and never a value. */
  slot?: string;
  /** The native error's own code, only when it looks like a plain identifier (for example ERR_SECURESTORE). */
  nativeCode?: string;
}

const AREA_LABEL: Record<StorageArea, string> = { secure: 'Secure store', kv: 'Key-value store', wipe: 'Wipe' };
const OPERATION_LABEL: Record<StorageOperation, string> = {
  read: 'read failed',
  write: 'write failed',
  delete: 'delete failed',
  serialise: 'could not turn the value into text',
  validate: 'refused an invalid request',
};

/**
 * The only error this layer throws. Its text is built here from fixed words and the first part of a key name:
 * the native error is not kept (no `cause`, no copied message), because native messages can repeat the value
 * that was being stored, and a value must never reach an error, a log line or a crash report.
 */
export class StorageError extends Error {
  readonly area: StorageArea;
  readonly operation: StorageOperation;
  readonly slot?: string;
  readonly nativeCode?: string;

  constructor(info: StorageErrorInfo, message?: string) {
    const where = info.slot ? ` (${info.slot})` : '';
    super(message ?? `${AREA_LABEL[info.area]} ${OPERATION_LABEL[info.operation]}${where}`);
    Object.setPrototypeOf(this, StorageError.prototype);
    this.name = 'StorageError';
    this.area = info.area;
    this.operation = info.operation;
    if (info.slot !== undefined) this.slot = info.slot;
    if (info.nativeCode !== undefined) this.nativeCode = info.nativeCode;
  }
}

/** First part of a key name ("deviceSecret.TEST0001" gives "deviceSecret"), limited to plain characters. */
export function slotOf(name: string): string {
  const first = String(name).split(/[.:]/)[0] ?? '';
  return /^[A-Za-z0-9_-]{1,40}$/.test(first) ? first : 'key';
}

function safeNativeCode(cause: unknown): string | undefined {
  const code = (cause as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(code) ? code : undefined;
}

/** Turns whatever a native module threw into a StorageError that holds no value. */
export function toStorageError(area: StorageArea, operation: StorageOperation, name: string, cause: unknown): StorageError {
  if (cause instanceof StorageError) return cause;
  return new StorageError({ area, operation, slot: slotOf(name), nativeCode: safeNativeCode(cause) });
}
