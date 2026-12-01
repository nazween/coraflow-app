/**
 * Change notices for tests (master plan section 7). A notice is `{module, entity, id, action, version}`; on the socket
 * a whole event carries one version for all its notices.
 *
 *   fakeNotice('exit_pass', 'pass', 12, 'approved')       one notice, with the next free version
 *   fakeNotice('feed', 'post', 3, 'created', 40)          with a version you choose
 *   noticeEvent([n1, n2], { version: 41, spread: 3 })     the data of a socket `change` event
 *   resetFakeNotices()                                    the version counter starts again at 1000
 */
import type { ChangeNotice } from '@/lib/modules';

let nextVersion = 1000;

/** One change notice. Without `version` it takes the next number of a counter that only goes up. */
export function fakeNotice(
  module: string,
  entity: string,
  id: number | string | null,
  action: string,
  version?: number,
): ChangeNotice {
  const taken = version ?? nextVersion;
  if (version === undefined) nextVersion += 1;
  return { module, entity, id, action, version: taken };
}

/** Starts the version counter again. `renderWithApp` calls it, so two tests never depend on each other's numbers. */
export function resetFakeNotices(): void {
  nextVersion = 1000;
}

export interface NoticeEventOptions {
  /** The event's version. Default: the highest version among the notices. */
  version?: number;
  /** Seconds over which receivers spread their refetch (plan 7). Default 3. */
  spread?: number;
}

/** The data of a socket `change` event: `{version, spread, notices: [{module, entity, id, action}]}`. */
export function noticeEvent(notices: readonly ChangeNotice[], options: NoticeEventOptions = {}) {
  const version = options.version ?? Math.max(0, ...notices.map((notice) => notice.version));
  return {
    version,
    spread: options.spread ?? 3,
    notices: notices.map(({ module, entity, id, action }) => ({ module, entity, id, action })),
  };
}
