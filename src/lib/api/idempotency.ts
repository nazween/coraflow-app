import { randomUUID } from 'expo-crypto';

/**
 * A new Idempotency-Key: a random uuid v4. Create one when a form opens and reuse it for every attempt to send
 * that one action, so that the server answers a repeat with the first result instead of doing it twice.
 */
export function newIdempotencyKey(): string {
  return randomUUID();
}
