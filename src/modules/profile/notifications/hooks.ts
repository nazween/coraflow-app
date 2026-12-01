/**
 * The hooks of "Notifications & sounds": the read, the editor that saves as the person flips, the push permission and the
 * test push. The screen only draws what these give it.
 */
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Linking } from 'react-native';

import { isApiError, type ApiError, type ApiMeta } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { getPushPermission, registerForPush, type PermissionState } from '@/lib/push';
import { useApiQuery, type ApiPage } from '@/lib/query';
import { haptic, toast } from '@/ui';

import { getPushPreferences, savePushPreferences, sendTestPush } from './api';
import { NOT_SAVED, NOT_SAVED_RATE_LIMITED, NOT_SAVED_TRY_AGAIN, testPushMessage } from './copy';
import { pushPreferencesKey } from './keys';
import { mutedKeys, type PushPreferences, type PushPreferencesChange } from './schemas';

// ---------------------------------------------------------------------------------------------------------
// The read
// ---------------------------------------------------------------------------------------------------------

/**
 * The person's sound choice and notification groups. Kept in memory only (`persist: false`) and read again every time the screen
 * opens, so that a save is always built from what the server said in this run and not from an old copy on the disk. It is also
 * read again when the app comes back to the foreground and when the connection returns (the query client's own managers).
 */
export function usePushPreferences(): UseQueryResult<PushPreferences, ApiError> {
  return useApiQuery<PushPreferences, ApiMeta, PushPreferences, ApiError>(
    pushPreferencesKey(),
    ({ signal }) => getPushPreferences(signal),
    { select: (page) => page.data, persist: false, refetchOnMount: 'always' },
  );
}

// ---------------------------------------------------------------------------------------------------------
// The editor
// ---------------------------------------------------------------------------------------------------------

/** A burst of flips waits this long after the last one and then goes out as one request. */
export const SAVE_DEBOUNCE_MS = 700;

/** The changes the server has not confirmed yet. A part that is left out has not changed. */
interface Draft {
  sound?: boolean;
  muted?: string[];
}

const NO_CHANGES: Draft = {};

function isEmpty(draft: Draft): boolean {
  return draft.sound === undefined && draft.muted === undefined;
}

function sameList(a: string[] | undefined, b: string[] | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** The server's answer with the unsaved changes laid over it. */
export function applyDraft(server: PushPreferences | undefined, draft: Draft): PushPreferences | undefined {
  if (!server) return undefined;
  const { muted } = draft;
  return {
    sound: draft.sound ?? server.sound,
    categories:
      muted === undefined
        ? server.categories
        : server.categories.map((category) => (category.locked ? category : { ...category, enabled: !muted.includes(category.key) })),
    keptMuted: server.keptMuted,
  };
}

/**
 * One sentence for a save that failed: the rate limit in its own words, the connection sentence only when no answer arrived (status
 * 0, or an error that is not the client's), and a neutral sentence when the server answered with a refusal or an error of its own.
 */
export function saveFailureMessage(error: unknown): string {
  if (!isApiError(error) || error.status === 0) return NOT_SAVED;
  return error.status === 429 ? NOT_SAVED_RATE_LIMITED : NOT_SAVED_TRY_AGAIN;
}

export interface PreferencesEditor {
  /** What the screen shows: the server's answer with the changes that are still on their way laid over it. */
  view: PushPreferences | undefined;
  setSound: (next: boolean) => void;
  /** Switches one group on or off. The locked group and unknown keys are ignored. */
  setCategory: (key: string, enabled: boolean) => void;
}

/**
 * Saves the switches as they are flipped. A flip shows at once (the answer of the server is never waited for) and a timer starts;
 * further flips restart it, so a burst of them is one `PUT` with the final state: `muted` always holds the whole list, `sound` is
 * sent when it changed. One request is out at a time: flips made while it is out go in the next one.
 *
 * When a save fails nothing of the unsent changes is kept: the switches spring back to the last answer the server gave (the cache
 * never holds an unconfirmed value) with an error haptic and a toast. When it works, the server's answer replaces the cache.
 *
 * Changes that are still waiting are sent at once when the screen closes and when the app leaves the foreground, so a person
 * who flips a switch and leaves is not undone by the timer.
 */
export function usePreferencesEditor(server: PushPreferences | undefined): PreferencesEditor {
  const client = useQueryClient();
  const [draft, setDraftState] = useState<Draft>(NO_CHANGES);

  // Refs so that two flips in one tick and the timer see the latest values, not the ones of the render that made them.
  const draftRef = useRef<Draft>(NO_CHANGES);
  const serverRef = useRef(server);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const flushRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    serverRef.current = server;
  }, [server]);

  const setDraft = useCallback((next: Draft) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const schedule = useCallback(() => {
    stopTimer();
    timer.current = setTimeout(() => {
      timer.current = null;
      void flushRef.current();
    }, SAVE_DEBOUNCE_MS);
  }, [stopTimer]);

  const flush = useCallback(async (): Promise<void> => {
    stopTimer();
    const sent = draftRef.current;
    // One request at a time: this flush is repeated when the one in flight ends (see below).
    if (inFlight.current || isEmpty(sent)) return;
    inFlight.current = true;

    const change: PushPreferencesChange = {};
    if (sent.sound !== undefined) change.sound = sent.sound;
    if (sent.muted !== undefined) change.muted = sent.muted;

    try {
      // A read that is still out (a refetch on open, on pull to refresh, on return to the foreground, a retry) was sent before this
      // save and would answer with the settings from before it. It is cancelled first, and once more when the save has answered
      // (for one started while the save was out), so that the save's answer is the last word on the cache. A cancelled read
      // stores nothing: the client stops on the abort before it parses the answer or keeps the sound copy.
      await client.cancelQueries({ queryKey: pushPreferencesKey() });
      const answer = await savePushPreferences(change);
      await client.cancelQueries({ queryKey: pushPreferencesKey() });
      client.setQueryData<ApiPage<PushPreferences>>(pushPreferencesKey(), (old) => ({ meta: old?.meta ?? {}, data: answer }));
      // What was flipped while the request was out stays; what it carried is now the server's.
      const now = draftRef.current;
      const rest: Draft = {};
      if (now.sound !== undefined && now.sound !== sent.sound) rest.sound = now.sound;
      if (now.muted !== undefined && !sameList(now.muted, sent.muted)) rest.muted = now.muted;
      setDraft(isEmpty(rest) ? NO_CHANGES : rest);
      if (!isEmpty(rest)) schedule();
    } catch (error) {
      stopTimer();
      setDraft(NO_CHANGES);
      haptic('error');
      toast({ message: saveFailureMessage(error), tone: 'danger' });
    } finally {
      inFlight.current = false;
    }
  }, [client, schedule, setDraft, stopTimer]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  // Unsent changes go out when the screen closes and when the app leaves the foreground (timers may not run there).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') void flushRef.current();
    });
    return () => {
      subscription.remove();
      void flushRef.current();
    };
  }, []);

  const update = useCallback(
    (next: Draft) => {
      setDraft(next);
      schedule();
    },
    [schedule, setDraft],
  );

  const setSound = useCallback(
    (next: boolean) => {
      const base = applyDraft(serverRef.current, draftRef.current);
      if (!base || base.sound === next) return;
      update({ ...draftRef.current, sound: next });
    },
    [update],
  );

  const setCategory = useCallback(
    (key: string, enabled: boolean) => {
      const base = applyDraft(serverRef.current, draftRef.current);
      const category = base?.categories.find((candidate) => candidate.key === key);
      if (!base || !category || category.locked || category.enabled === enabled) return;
      const categories = base.categories.map((candidate) => (candidate.key === key ? { ...candidate, enabled } : candidate));
      update({ ...draftRef.current, muted: mutedKeys({ categories, keptMuted: base.keptMuted }) });
    },
    [update],
  );

  const view = useMemo(() => applyDraft(server, draft), [server, draft]);
  return { view, setSound, setCategory };
}

// ---------------------------------------------------------------------------------------------------------
// The push permission
// ---------------------------------------------------------------------------------------------------------

export interface PushPermissionControl {
  /** `undefined` until the phone has answered the first time, then the permission, or null when it could not say. */
  permission: PermissionState | null | undefined;
  /** "Allow" is running: the system prompt is up, or the registration is still going. */
  busy: boolean;
  /** Reads the permission again (the screen's pull to refresh). */
  refresh: () => Promise<void>;
  /** The system prompt for a person who has never been asked, then the registration of this phone. */
  allow: () => Promise<void>;
  /** The phone's own Settings page for CoraFlow. */
  openSettings: () => Promise<void>;
}

/**
 * Where the push permission stands. It is read when the screen opens and again whenever the app comes back to the foreground, which
 * is how the status follows a person who switched notifications on in the phone's Settings and returned here.
 */
export function usePushPermission(): PushPermissionControl {
  const me = useMe();
  const userId = me?.user.id ?? null;
  const [permission, setPermission] = useState<PermissionState | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const next = await getPushPermission();
    if (mounted.current) setPermission(next);
  }, []);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const allow = useCallback(async () => {
    if (userId === null) return;
    setBusy(true);
    try {
      // Asks the system when the person has never been asked, then registers this phone's token with the server. It never throws.
      await registerForPush({ userId, askPermission: true });
    } finally {
      await refresh();
      if (mounted.current) setBusy(false);
    }
  }, [refresh, userId]);

  const openSettings = useCallback(async () => {
    try {
      await Linking.openSettings();
    } catch {
      toast({ message: "Couldn't open Settings. Open it from your home screen.", tone: 'danger' });
    }
  }, []);

  return { permission, busy, refresh, allow, openSettings };
}

// ---------------------------------------------------------------------------------------------------------
// The test push
// ---------------------------------------------------------------------------------------------------------

export interface TestPushControl {
  sending: boolean;
  /** The sentence about the last test, or null before one has been sent. */
  message: string | null;
  send: () => Promise<void>;
}

/** "Send a test notification": one request at a time, and the way it ended in words (also read out to a screen reader). */
export function useTestPush(): TestPushControl {
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const send = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setMessage(null);
    try {
      const sentence = testPushMessage(await sendTestPush());
      if (!mounted.current) return;
      setMessage(sentence);
      // iOS has no live regions: this is how VoiceOver hears the result.
      void Promise.resolve(AccessibilityInfo.announceForAccessibility(sentence)).catch(() => undefined);
    } finally {
      busy.current = false;
      if (mounted.current) setSending(false);
    }
  }, []);

  return { sending, message, send };
}
