import { PushError } from './types';

/**
 * Settles with `promise`, or rejects with PushError 'timeout' after `ms`. The work behind `promise` is not
 * cancelled (a native call cannot be), so a caller must be fine with it finishing late.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new PushError('timeout', 'The call took too long')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * A short text that is the same for the same input: two 32-bit hashes and the length. It lets the app compare
 * tokens (and remember which tap it handled) without keeping the value itself in storage. It is not a secret and
 * not a cryptographic hash: it only decides "same or different".
 */
export function fingerprint(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}.${value.length}`;
}

/** A set that forgets its oldest entries, so a long session cannot grow it without end. */
export class BoundedSet {
  private readonly items = new Set<string>();

  constructor(private readonly max: number) {}

  has(value: string): boolean {
    return this.items.has(value);
  }

  add(value: string): void {
    this.items.delete(value);
    this.items.add(value);
    while (this.items.size > this.max) {
      const oldest = this.items.values().next().value as string;
      this.items.delete(oldest);
    }
  }
}
