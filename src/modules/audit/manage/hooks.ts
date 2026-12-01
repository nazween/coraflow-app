/**
 * Online-only writes for schedules, assets and training. A change notice for the same entity
 * (`schedule`, `asset`, `training`) is what a successful write asks the cache to read again.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { newIdempotencyKey } from '@/lib/api';
import { useCaps } from '@/lib/modules';
import { requireOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { confirm, toast, type ConfirmOptions } from '@/ui';

import { isForbiddenError } from '../core/hooks';
import { auditNoticeKeys } from '../keys';

import { deleteAsset, deleteProgram, deleteSchedule } from './api';

export const NO_ACCESS_MESSAGE = "You don't have access to do that.";

export const OFFLINE: unique symbol = Symbol('offline');

export type ManageEntity = 'schedule' | 'asset' | 'training';

export function refreshManage(client: QueryClient, entity: ManageEntity, id: number | null, action: 'updated' | 'deleted'): Promise<void> {
  return invalidateForNotice(client, auditNoticeKeys({ module: 'audit', entity, id, action, version: 0 }));
}

export type OnlineWrite = <R>(write: () => Promise<R>) => Promise<R | typeof OFFLINE>;

export function useOnlineWrite(): OnlineWrite {
  return useCallback(async <R,>(write: () => Promise<R>): Promise<R | typeof OFFLINE> => {
    let allowed = false;
    requireOnline(
      () => {
        allowed = true;
      },
      { toast },
    );
    return allowed ? write() : OFFLINE;
  }, []);
}

export interface KeptKeys {
  keyFor: (payload: unknown) => string;
  forget: (payload?: unknown) => void;
}

/**
 * Sends one online write, keeps its Idempotency-Key until it lands, then asks the cache to read the entity again.
 * Answers null when there is no connection (the guard already says "Needs a connection").
 */
export async function finishWrite(
  onlineWrite: OnlineWrite,
  kept: KeptKeys,
  client: QueryClient,
  entity: ManageEntity,
  payload: unknown,
  run: (idempotencyKey: string) => Promise<number>,
  message: string,
): Promise<number | null> {
  const saved = await onlineWrite(() => run(kept.keyFor(payload)));
  if (saved === OFFLINE) return null;
  kept.forget(payload);
  void refreshManage(client, entity, saved, 'updated');
  toast({ message, tone: 'success' });
  return saved;
}

/** Reuses the Idempotency-Key when the same payload is sent again after a lost answer. */
export function useKeptKey(): KeptKeys {
  const kept = useRef(new Map<string, string>());
  const keyFor = useCallback((payload: unknown) => {
    const fingerprint = JSON.stringify(payload) ?? '';
    const buckets = kept.current;
    let key = buckets.get(fingerprint);
    if (key === undefined) {
      key = newIdempotencyKey();
      buckets.set(fingerprint, key);
    }
    return key;
  }, []);
  const forget = useCallback((payload?: unknown) => {
    if (payload === undefined) kept.current.clear();
    else kept.current.delete(JSON.stringify(payload) ?? '');
  }, []);
  return useMemo(() => ({ keyFor, forget }), [keyFor, forget]);
}

export interface ManageAccess {
  access: boolean;
  schedules: boolean;
  assets: boolean;
  training: boolean;
}

export function useManageAccess(): ManageAccess {
  const caps = useCaps();
  return {
    access: caps.can('audit.access'),
    schedules: caps.can('audit.schedules'),
    assets: caps.can('audit.assets'),
    training: caps.can('audit.training'),
  };
}

interface DeleteSpec {
  title: string;
  message: string;
  run: (id: number) => Promise<void>;
  entity: ManageEntity;
  done: string;
  failed: string;
}

export const SCHEDULE_DELETE: DeleteSpec = {
  title: 'Delete this schedule?',
  message: 'The schedule is removed. This cannot be undone.',
  run: deleteSchedule,
  entity: 'schedule',
  done: 'Schedule deleted',
  failed: "We couldn't delete that schedule. Try again.",
};

export const ASSET_DELETE: DeleteSpec = {
  title: 'Delete this asset?',
  message: 'The asset is marked retired and leaves the list. This cannot be undone.',
  run: deleteAsset,
  entity: 'asset',
  done: 'Asset deleted',
  failed: "We couldn't delete that asset. Try again.",
};

export const PROGRAM_DELETE: DeleteSpec = {
  title: 'Delete this programme?',
  message: 'Its sessions are deleted with it. This cannot be undone.',
  run: deleteProgram,
  entity: 'training',
  done: 'Programme deleted',
  failed: "We couldn't delete that programme. Try again.",
};

/** Online only, and only after a destructive confirm(). Answers true when the record was deleted. */
export function useRecordDelete(spec: DeleteSpec): (id: number, opener?: ConfirmOptions['opener']) => Promise<boolean> {
  const client = useQueryClient();
  return useCallback(
    async (id: number, opener?: ConfirmOptions['opener']) => {
      let allowed = false;
      requireOnline(
        () => {
          allowed = true;
        },
        { toast },
      );
      if (!allowed) return false;
      const yes = await confirm({ title: spec.title, message: spec.message, confirmLabel: 'Delete', destructive: true, opener });
      if (!yes) return false;
      try {
        await spec.run(id);
      } catch (error) {
        toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : spec.failed, tone: 'danger' });
        return false;
      }
      void refreshManage(client, spec.entity, id, 'deleted');
      toast({ message: spec.done, tone: 'success' });
      return true;
    },
    [client, spec],
  );
}
