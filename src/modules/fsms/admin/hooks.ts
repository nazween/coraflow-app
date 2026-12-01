/**
 * The queries and the writes of the admin screens: the settings and the access list (one query each, holding the whole answer,
 * which every settings screen edits a copy of), the month report, and the two saves. Small things every screen needs are the
 * board's (`../board/hooks`): going back, opening a route, reading a route parameter, and the sentence of an error.
 */
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getSession, useSessionStore } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useApiQuery } from '@/lib/query';
import { errorSentence, haptic, toast, type ErrorLike } from '@/ui';

import { isForbiddenError, serverSentence } from '../board/hooks';
import { fsmsKeys } from '../keys';
import { fetchAccess, fetchReport, fetchSettings, saveAccess, saveSettings } from './api';
import type { AccessSaveBody, SettingsSaveBody } from './payloads';
import { sharedRetryKeys } from './retryKey';
import type { AccessPerson, FsmsReport, FsmsSettings } from './schemas';

// ---------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------

export const SETTINGS_ROUTE = '/m/fsms/settings';

/** The pages under the settings: one route file each. */
export const SETTINGS_PAGES = ['access', 'outlets', 'forms', 'units', 'checklist', 'roster', 'service-times', 'limits'] as const;
export type SettingsPage = (typeof SETTINGS_PAGES)[number];

export const settingsRoute = (page: SettingsPage): string => `${SETTINGS_ROUTE}/${page}`;

// ---------------------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------------------

/** The server's own sentences, for the moment the app hides a screen before asking (`fsms.verify`, `fsms.admin`). */
export const REPORTS_FORBIDDEN_TITLE = 'Reports are for FSMS admins and verifiers';
export const ADMIN_ONLY_TITLE = 'FSMS admins only';

export const SAVED = 'Saved';

// ---------------------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------------------

type Meta = Record<string, unknown>;

/** What a query holds: the answer of the gateway, with its `meta`. */
export interface GatewayPage<T> {
  data: T;
  meta: Meta;
}

/**
 * The settings, whole. Every settings screen edits a copy and sends one section; the answer of the save replaces this. Never kept
 * on the phone's disk: the screens are online only, and a form must never start from a day-old copy.
 */
export function useSettingsQuery(enabled = true) {
  return useApiQuery<FsmsSettings, Meta>(
    fsmsKeys.settings(),
    async ({ signal }) => {
      const answer = await fetchSettings(signal);
      // The server answered the settings: the person may read them again, whatever an earlier save said.
      setSettingsForbidden(false);
      return answer;
    },
    { enabled, persist: false },
  );
}

/**
 * Who has access and what each person does. The answer of a save replaces this. Never kept on the phone's disk: it is other
 * people's details in bulk, on an online-only screen.
 */
export function useAccessQuery(enabled = true) {
  return useApiQuery<AccessPerson[], Meta>(fsmsKeys.access(), ({ signal }) => fetchAccess(signal), { enabled, persist: false });
}

/** The month report of one outlet. A record notice makes it stale (`fsmsNoticeKeys`). */
export function useReportQuery(outletId: number | null, month: string) {
  return useApiQuery<FsmsReport, Meta>(fsmsKeys.report(outletId ?? 0, month), ({ signal }) => fetchReport(outletId ?? 0, month, signal), {
    enabled: outletId !== null,
  });
}

/** Puts an answer into the cache where its query reads it, keeping the `meta` of the answer it replaces. */
export function putAnswer<T>(client: QueryClient, key: readonly unknown[], data: T): void {
  client.setQueryData<GatewayPage<T>>(key, (old) => ({ data, meta: old?.meta ?? {} }));
}

// ---------------------------------------------------------------------------------------------------------
// The saves (online only; the screen asks `requireOnline` first)
// ---------------------------------------------------------------------------------------------------------

export interface SaveState {
  /** A save is on its way: the controls that read it grey out. */
  busy: boolean;
  /** The server answered 403 to a save: the person is no longer allowed to do it. */
  forbidden: boolean;
}

/*
 * Whether the server answered 403 to a save of the settings. It is one flag for the whole module, not one for each form: every
 * settings page and every sheet sends through its own save, and the refusal of any of them means the person is no longer an FSMS
 * admin, so every page becomes the forbidden state. It is said of one person: it is kept with their user id, so on a shared phone
 * the next person does not open a settings page under it. A settings read that succeeds says they are an admin again.
 */
let refusedFor: { userId: number | null } | null = null;
const forbiddenListeners = new Set<() => void>();

function setSettingsForbidden(value: boolean): void {
  const next = value ? { userId: getSession().userId } : null;
  if ((next === null) === (refusedFor === null)) return;
  refusedFor = next;
  for (const listener of forbiddenListeners) listener();
}

function forbiddenFor(userId: number | null): boolean {
  // A session that is signed in knows its user. A refusal kept without one would be everybody's, so it is nobody's.
  return refusedFor !== null && userId !== null && refusedFor.userId === userId;
}

export function useSettingsForbidden(): boolean {
  const userId = useSessionStore((state) => state.userId);
  return useSyncExternalStore(
    (listener) => {
      forbiddenListeners.add(listener);
      return () => forbiddenListeners.delete(listener);
    },
    () => forbiddenFor(userId),
    () => forbiddenFor(userId),
  );
}

/**
 * One save of a gateway write. One runs at a time. Its Idempotency-Key is kept for a second press on the very same write whose
 * first answer never came (`retryKey.ts`), by the shared keys, which outlive the form. The answer is put in the cache by `apply`,
 * and a "Saved" toast with the success haptic confirms it, unless `confirm` is false (several saves made by one press of Save
 * confirm once: by the last of them). A refusal is thrown for the screen to show the server's sentence where it belongs.
 */
function useSave<TBody, TAnswer>(
  action: 'settings_save' | 'access_save',
  send: (body: TBody, idempotencyKey: string) => Promise<TAnswer>,
  apply: (answer: TAnswer) => void,
  onRefused?: (error: unknown) => void,
) {
  const [busy, setBusy] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const lock = useRef(false);

  const run = useCallback(
    async (body: TBody, confirm = true): Promise<TAnswer> => {
      // One save at a time: a second press while one is out sends nothing.
      if (lock.current) throw new Error('A save is already on its way.');
      lock.current = true;
      const write = { action, userId: getSession().userId, body };
      const key = sharedRetryKeys.keyFor(write);
      setBusy(true);
      try {
        const answer = await send(body, key);
        sharedRetryKeys.settle(write);
        apply(answer);
        if (confirm) {
          void haptic('success');
          toast({ message: SAVED, tone: 'success' });
        }
        return answer;
      } catch (error) {
        sharedRetryKeys.settle(write, error);
        if (isForbiddenError(error)) {
          setForbidden(true);
          onRefused?.(error);
        }
        throw error;
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [action, send, apply, onRefused],
  );

  return { run, busy, forbidden };
}

const sendSettings = (body: SettingsSaveBody, idempotencyKey: string) => saveSettings(body, { idempotencyKey });
const sendAccess = (body: AccessSaveBody, idempotencyKey: string) => saveAccess(body, { idempotencyKey });

/** Saves one section of the settings. The whole settings the server answers with replace the loaded ones. */
export function useSettingsSave(): SaveState & { save: (body: SettingsSaveBody, confirm?: boolean) => Promise<FsmsSettings> } {
  const client = useQueryClient();
  const apply = useCallback(
    (settings: FsmsSettings) => {
      putAnswer(client, fsmsKeys.settings(), settings);
      // The board is built from the outlets, the forms, the checklist and the team: read it again where it is on screen.
      void client.invalidateQueries({ queryKey: fsmsKeys.bootstrap(), refetchType: 'active' });
    },
    [client],
  );
  const { run, ...state } = useSave('settings_save', sendSettings, apply, () => setSettingsForbidden(true));
  return { save: run, ...state };
}

/** Saves what one person does. The whole access list the server answers with replaces the loaded one. */
export function useAccessSave(): SaveState & { save: (body: AccessSaveBody, confirm?: boolean) => Promise<AccessPerson[]> } {
  const client = useQueryClient();
  const apply = useCallback((people: AccessPerson[]) => putAnswer(client, fsmsKeys.access(), people), [client]);
  const { run, ...state } = useSave('access_save', sendAccess, apply);
  return { save: run, ...state };
}

// ---------------------------------------------------------------------------------------------------------
// What a settings page needs
// ---------------------------------------------------------------------------------------------------------

/** Whether the person may be here (`fsms.admin`), the settings as loaded, and the save. */
export function useSettingsPage() {
  const admin = useCan('fsms.admin');
  const query = useSettingsQuery(admin);
  const saver = useSettingsSave();
  return { admin, query, settings: query.data?.data ?? null, ...saver, forbidden: useSettingsForbidden() };
}

/** The sentence to show for a failed save: the server's own when it answered one (a 4xx), else the kit's sentence. */
export function saveSentence(error: unknown): string {
  return serverSentence(error) ?? errorSentence(error as ErrorLike);
}

/**
 * The saves of one form or screen: one at a time. Each keeps the server's sentence for the place that asked for it, and says
 * whether the server took the write. `sendAll` makes several saves in a row for one press of Save (the checklist's changed areas):
 * the "Saved" toast and the haptic come once, after the last.
 */
export function useSendSave<T = FsmsSettings>(saveSection?: (body: SettingsSaveBody, confirm?: boolean) => Promise<T>) {
  // Left out, the save is the settings save of the module (the answer replaces the loaded settings).
  const settings = useSettingsSave();
  const save = saveSection ?? (settings.save as (body: SettingsSaveBody, confirm?: boolean) => Promise<T>);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  /** The server's answer, or null when it refused (its sentence is then `error`). `confirm` false: the toast and the haptic are left to the caller. */
  const send = useCallback(
    async (body: SettingsSaveBody, confirm = true): Promise<T | null> => {
      setError(null);
      setSending(true);
      try {
        return await save(body, confirm);
      } catch (caught) {
        setError(saveSentence(caught));
        return null;
      } finally {
        setSending(false);
      }
    },
    [save],
  );

  /** Several saves in a row; it stops at the first the server refuses, whose sentence then shows. Nothing saved: no "Saved". */
  const sendAll = useCallback(
    async (bodies: readonly SettingsSaveBody[]): Promise<T | null> => {
      let answer: T | null = null;
      for (const [index, body] of bodies.entries()) {
        answer = await send(body, index === bodies.length - 1);
        if (answer === null) return null;
      }
      return answer;
    },
    [send],
  );

  return { error, sending, send, sendAll };
}
