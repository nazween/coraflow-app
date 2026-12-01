/**
 * The calls of the Sign-in methods module (wave D plan section 5.9). Every endpoint needs `signin_admin.access`, which
 * only the shared sysadmin account holds; the server refuses anyone else with a 403.
 *
 *   GET    /admin/signin-methods/{id}                          the state
 *   POST   /admin/signin-methods/{id}/pin/reset                the new state
 *   DELETE /admin/signin-methods/{id}/pin                      the new state
 *   DELETE /admin/signin-methods/{id}/passkeys                 the new state
 *   DELETE /admin/signin-methods/{id}/passkeys/{passkeyId}     the new state
 *   DELETE /admin/signin-methods/{id}/social/{google|apple}    the new state
 *
 * `{id}` is `users.id`. The refusals are 409 `conflict` with a `reason` (`no_pin`, `cannot_use_pin`,
 * `cannot_use_passkey`, `not_connected`) and the server's own sentence in `message`.
 *
 * A write answers the new state, with one exception: the state holds a key named `pin`, which the idempotency middleware
 * treats as possibly secret, so a *replay* of a success answers `{data: null, meta: {replayed, refetch}}`. A write
 * function then returns `null`, which means "read the state again". It does the same when the answer is not the state's
 * shape, because the change has been made either way and the screen must show what the server now holds.
 *
 * No function sends an idempotency key of its own: the client makes a new one for every call.
 */
import { api, isApiError, type ApiMeta, type ApiResult } from '@/lib/api';

import { signinStateSchema, type SigninState, type SocialProvider } from './schemas';

const BASE = '/admin/signin-methods';

/** The path of one person. The id comes from a route, so it is encoded. */
function personPath(id: number | string): string {
  return `${BASE}/${encodeURIComponent(String(id))}`;
}

/** The state of one person's sign-in methods. A payload that is not the contract throws, so no screen sees it. */
export async function fetchSigninState(
  id: number | string,
  signal?: AbortSignal,
): Promise<{ data: SigninState; meta: ApiMeta }> {
  const result = await api.get<unknown>(personPath(id), { signal });
  return { data: signinStateSchema.parse(result.data), meta: result.meta };
}

/** The new state from a write's answer, or null when the screen has to read it again (see the top of this file). */
function stateFrom(result: ApiResult<unknown>): SigninState | null {
  if (result.data === null || result.data === undefined) return null;
  const parsed = signinStateSchema.safeParse(result.data);
  return parsed.success ? parsed.data : null;
}

/** Resets the PIN: the person chooses a new one at their next password sign-in. 409 `no_pin` or `cannot_use_pin`. */
export async function resetPin(id: number | string): Promise<SigninState | null> {
  return stateFrom(await api.post<unknown>(`${personPath(id)}/pin/reset`));
}

/** Removes the PIN and the person's trusted phones. 409 `no_pin` or `cannot_use_pin`. */
export async function removePin(id: number | string): Promise<SigninState | null> {
  return stateFrom(await api.delete<unknown>(`${personPath(id)}/pin`));
}

/** Removes every passkey of the person. 409 `cannot_use_passkey`. */
export async function removeAllPasskeys(id: number | string): Promise<SigninState | null> {
  return stateFrom(await api.delete<unknown>(`${personPath(id)}/passkeys`));
}

/** Removes one passkey. 409 `cannot_use_passkey`; 404 when the passkey is not this person's. */
export async function removePasskey(id: number | string, passkeyId: number | string): Promise<SigninState | null> {
  return stateFrom(await api.delete<unknown>(`${personPath(id)}/passkeys/${encodeURIComponent(String(passkeyId))}`));
}

/** Disconnects Google or Apple. 409 `not_connected` when nothing was linked. */
export async function disconnectSocial(id: number | string, provider: SocialProvider): Promise<SigninState | null> {
  return stateFrom(await api.delete<unknown>(`${personPath(id)}/social/${provider}`));
}

/** The reasons the server gives for refusing a write that cannot apply to this person. */
export const REFUSAL_REASONS = ['no_pin', 'cannot_use_pin', 'cannot_use_passkey', 'not_connected'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** Why the server refused the write with a 409, when it is one of the four known reasons; otherwise null. */
export function refusalReason(error: unknown): RefusalReason | null {
  if (!isApiError(error) || error.status !== 409) return null;
  return (REFUSAL_REASONS as readonly string[]).includes(error.reason ?? '') ? (error.reason as RefusalReason) : null;
}

/** Any 409 that is not a forced sign-in step: the state changed under the screen, so it is read again. */
export function isStateConflict(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && !error.isForced();
}
