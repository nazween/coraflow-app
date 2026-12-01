/**
 * Shared types of the files helpers: the one error they throw, and the shapes they return.
 *
 * Nothing here imports `@/lib/api` or the auth core (the files helpers sit below both), so the error is a small
 * copy of ApiError's shape. It carries the same name and the same fields and predicates, which means code that
 * handles an ApiError (`isApiError(error)`, `error.status === 404`, `error.message` in a toast) handles this too.
 */

export interface FileErrorInit {
  /** HTTP status of the answer; 0 when nothing came back or the failure happened on the phone. */
  status: number;
  /**
   * The envelope's `error.code` (plan section 5.2) for a failed download, or one of ours: network, aborted,
   * invalid_url, storage_failed, share_failed, picker_failed, file_too_large, invalid_file, server_error.
   */
  code: string;
  /** A plain sentence that is safe to show to the person. */
  message: string;
  fields?: Record<string, string[]>;
  reason?: string | null;
  /** Seconds to wait before trying again, from the Retry-After header. */
  retryAfter?: number | null;
  /** Every other key the server put in the error object. */
  extra?: Record<string, unknown>;
}

const FORCED_CODES = ['first_login', 'new_pin'];

export class FileError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string[]>;
  readonly reason: string | null;
  readonly retryAfter: number | null;
  readonly extra: Record<string, unknown>;

  constructor(init: FileErrorInit) {
    super(init.message);
    // Keeps instanceof working when the class is compiled down to functions.
    Object.setPrototypeOf(this, new.target.prototype);
    // Same name as ApiError on purpose: isApiError() in @/lib/api recognises an error by name, status and code.
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.fields = init.fields ?? {};
    this.reason = init.reason ?? null;
    this.retryAfter = init.retryAfter ?? null;
    this.extra = init.extra ?? {};
  }

  isAuth(): boolean {
    return this.status === 401;
  }

  isForced(): boolean {
    return this.status === 409 && FORCED_CODES.includes(this.code);
  }

  isValidation(): boolean {
    return this.code === 'validation_failed';
  }

  isRetryable(): boolean {
    if (this.code === 'network' || this.code === 'timeout') return true;
    if (this.status === 429 || this.status === 502 || this.status === 503 || this.status === 504) return true;
    return this.status === 409 && this.code === 'idempotency_in_progress';
  }

  fieldError(name: string): string | undefined {
    return this.fields[name]?.[0];
  }

  isForbidden(): boolean {
    return this.status === 403;
  }

  isNotFound(): boolean {
    return this.status === 404;
  }

  isUpgradeRequired(): boolean {
    return this.status === 426;
  }

  isConflict(): boolean {
    return this.status === 409 && (this.code === 'conflict' || this.code === 'stale');
  }

  isNetwork(): boolean {
    return this.code === 'network' || this.code === 'timeout';
  }

  isAborted(): boolean {
    return this.code === 'aborted';
  }

  /** The person (or the code) chose a file above the byte limit. */
  isTooLarge(): boolean {
    return this.code === 'file_too_large';
  }
}

/** A file ready for the upload form. `type` is a MIME type. */
export interface PickedFile {
  /** A file:// URI in the cache folder (or the picker's own copy). */
  uri: string;
  /** A safe name with an extension, for the multipart part. */
  name: string;
  type: string;
  /** Bytes. 0 when the size could not be read. */
  size: number;
  canceled?: never;
  denied?: never;
}

export interface PickedImage extends PickedFile {
  width: number;
  height: number;
}

/** The person closed the picker without choosing. Not an error. */
export interface PickCanceled {
  canceled: true;
  denied?: never;
}

/** The person (or the system) refused the permission. Not an error: show a hint, offer Settings. */
export interface PickDenied {
  denied: true;
  canceled?: never;
  permission: 'camera' | 'library';
  /** false when the system will not ask again, so the only way forward is the Settings app. */
  canAskAgain: boolean;
}

export type PickImageResult = PickedImage | PickCanceled | PickDenied;
export type PickDocumentResult = PickedFile | PickCanceled;

export function isPicked<T extends PickedFile>(result: T | PickCanceled | PickDenied): result is T {
  return !result.canceled && !result.denied;
}

export function isDenied(result: PickedFile | PickCanceled | PickDenied): result is PickDenied {
  return result.denied === true;
}

export function isCanceled(result: PickedFile | PickCanceled | PickDenied): result is PickCanceled {
  return result.canceled === true;
}

/** The object React Native's FormData needs for a file part. */
export interface FormFile {
  uri: string;
  name: string;
  type: string;
}
