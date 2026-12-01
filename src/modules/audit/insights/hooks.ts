/**
 * Online-only writes for this task, and what a person may open. A lost answer is retried with the same Idempotency-Key.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { newIdempotencyKey } from '@/lib/api';
import { useCaps } from '@/lib/modules';
import { requireOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { toast } from '@/ui';

import { auditNoticeKeys } from '../keys';

export const OFFLINE: unique symbol = Symbol('offline');

export interface InsightAccess {
  access: boolean;
  analytics: boolean;
  activityLog: boolean;
  settings: boolean;
}

export function useInsightAccess(): InsightAccess {
  const caps = useCaps();
  return {
    access: caps.can('audit.access'),
    analytics: caps.can('audit.analytics'),
    activityLog: caps.can('audit.activity_log'),
    settings: caps.can('audit.settings'),
  };
}

/** Asks again for settings and the activity log, the queries a settings notice makes stale. */
export function refreshSettings(client: QueryClient): Promise<void> {
  return invalidateForNotice(client, auditNoticeKeys({ module: 'audit', entity: 'settings', id: null, action: 'updated', version: 0 }));
}

export function useRefreshSettings(): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(() => refreshSettings(client), [client]);
}

export function useOnlineWrite(): <R>(write: () => Promise<R>) => Promise<R | typeof OFFLINE> {
  return useCallback(async <R>(write: () => Promise<R>): Promise<R | typeof OFFLINE> => {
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

/** One Idempotency-Key per payload until that write succeeds. */
export function useKeptKey(): { keyFor: (payload: unknown) => string; forget: (payload?: unknown) => void } {
  const kept = useRef(new Map<string, string>());
  const keyFor = useCallback((payload: unknown) => {
    const fingerprint = JSON.stringify(payload) ?? '';
    const existing = kept.current.get(fingerprint);
    if (existing !== undefined) return existing;
    const key = newIdempotencyKey();
    kept.current.set(fingerprint, key);
    return key;
  }, []);
  const forget = useCallback((payload?: unknown) => {
    if (payload === undefined) kept.current.clear();
    else kept.current.delete(JSON.stringify(payload) ?? '');
  }, []);
  return useMemo(() => ({ keyFor, forget }), [keyFor, forget]);
}
