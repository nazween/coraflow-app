/**
 * The hooks the profile screens share: the profile read, the refresh after a write, the optimistic notification channel and a
 * countdown. The screens and components only ever read the profile through `useProfile`, so the Me tab and the full profile are
 * one request and one cache entry.
 */
import { useQueryClient, useMutation, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import { isApiError, type ApiError, type ApiMeta } from '@/lib/api';
import { refreshMe, useMe } from '@/lib/auth';
import { requireOnline } from '@/lib/net';
import { useApiQuery, type ApiPage } from '@/lib/query';
import { toast } from '@/ui';

import { fetchProfile, saveChannel, type Profile } from '../api';
import { detailKey } from '../keys';
import type { Channel } from '../schemas';
import { describeFailure, secondsUntil } from './format';

/**
 * The person's own record. Kept on the disk (it is theirs alone) and shown from there when the phone is offline. It is read
 * again whenever the screen that shows it comes back into focus: the website and the old app change the same record and send
 * no notice for some of it (wave A plan 3.4, "Accepted gaps").
 *
 * The portal records a `me` notice after every profile write (also one made on the website). The shell answers it by reading `/me`
 * again, and the registry hands a notice to the manifest whose id is the notice's module, which a `me` notice has none of. So the
 * move of `me.versions.me` (the version of that very notice) is what refreshes the profile here, live and without a shell change.
 */
export function useProfile(): UseQueryResult<Profile, ApiError> {
  const query = useApiQuery<Profile, ApiMeta, Profile, ApiError>(detailKey(), async ({ signal }) => ({ data: await fetchProfile(signal) }), {
    select: (page) => page.data,
  });

  const { refetch } = query;

  const meVersion = useMe()?.versions.me ?? null;
  const seenVersion = useRef(meVersion);
  useEffect(() => {
    const before = seenVersion.current;
    seenVersion.current = meVersion;
    // A read already out (the one a write started, say) is reused rather than cancelled and started again.
    if (before !== null && meVersion !== null && meVersion !== before) void refetch({ cancelRefetch: false });
  }, [meVersion, refetch]);

  const focused = useScreenFocus();
  const wasBlurred = useRef(false);
  useEffect(() => {
    if (!focused) {
      wasBlurred.current = true;
      return;
    }
    if (wasBlurred.current) {
      wasBlurred.current = false;
      void refetch({ cancelRefetch: false });
    }
  }, [focused, refetch]);

  return query;
}

/**
 * What every successful write does next (acceptance 10): read the profile and the person's `me` again, so the avatar, the
 * verification state and the pending number are the server's. It never rejects.
 */
export function useAfterWrite(): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(async () => {
    await Promise.allSettled([client.invalidateQueries({ queryKey: detailKey(), refetchType: 'active' }), refreshMe()]);
  }, [client]);
}

/** Runs `run` when the phone is online, or says "Needs a connection". */
export function whenOnline(run: () => unknown): boolean {
  return requireOnline(run, { toast });
}

/** For a handler that has to await its own request: true when the phone is online, otherwise it says "Needs a connection" and answers false. */
export function ensureOnline(): boolean {
  return requireOnline(() => undefined, { toast });
}

export interface ChannelControl {
  /** What the person has chosen right now (optimistic while a save is out), or undefined before the profile is there. */
  value: Channel | undefined;
  /** True while a save is out. */
  saving: boolean;
  /** Saves a choice: it shows at once and goes back if the server refuses. */
  choose: (next: Channel) => void;
}

/**
 * The notification channel. The choice is exactly the `notification_channel` the profile holds, so it survives a reload. A press
 * changes the cached profile first (optimistic), then saves; a failure puts the old value back and says so. A save that is
 * out blocks the next press, so two quick presses cannot reach the server out of order.
 */
export function useChannelControl(profile: Profile | undefined): ChannelControl {
  const client = useQueryClient();
  const afterWrite = useAfterWrite();

  const mutation = useMutation<void, unknown, Channel, { previous: ApiPage<Profile> | undefined }>({
    mutationFn: (channel) => saveChannel(channel),
    // Nothing reads the result of a save afterwards, so the mutation is not kept around.
    gcTime: 0,
    onMutate: async (channel) => {
      await client.cancelQueries({ queryKey: detailKey() });
      const previous = client.getQueryData<ApiPage<Profile>>(detailKey());
      client.setQueryData<ApiPage<Profile>>(detailKey(), (old) => (old ? { ...old, data: { ...old.data, channel } } : old));
      return { previous };
    },
    onError: (error, _channel, context) => {
      if (context?.previous) client.setQueryData<ApiPage<Profile>>(detailKey(), context.previous);
      toast({ message: isApiError(error) && error.isValidation() ? describeFailure(error) : "Couldn't save. Check your connection.", tone: 'danger' });
    },
    onSuccess: () => {
      void afterWrite();
    },
  });

  const { mutate, isPending } = mutation;
  const choose = useCallback(
    (next: Channel) => {
      if (isPending) return;
      whenOnline(() => mutate(next));
    },
    [isPending, mutate],
  );

  return { value: profile?.channel, saving: isPending, choose };
}

export interface Countdown {
  /** Whole seconds left, rounded up: a countdown that starts at 59 s shows 0:59 first and reaches 0 only at the end. 0 when none runs. */
  left: number;
  /** True from `start` on, also once it has reached 0; false before it started and after `stop`. */
  active: boolean;
  /** Starts (or restarts) a countdown of `seconds`. Call it from an event or an answer, never while rendering. */
  start: (seconds: number) => void;
  /** Stops it and shows 0. */
  stop: () => void;
}

interface Clock {
  /** Epoch milliseconds at which it ends, or null when nothing runs. */
  deadline: number | null;
  /** The last time the clock was read, epoch milliseconds. */
  now: number;
}

/**
 * A countdown that ticks once a second while it runs and costs nothing while it does not. The deadline and the reading of the
 * clock are written together in `start`, so the first frame already shows the whole span (never a stale reading). With
 * `initialSeconds` it is running from the first render (a code that was sent before this screen opened).
 */
export function useCountdown(initialSeconds?: number | (() => number)): Countdown {
  const [clock, setClock] = useState<Clock>(() => {
    if (initialSeconds === undefined) return { deadline: null, now: 0 };
    const seconds = typeof initialSeconds === 'function' ? initialSeconds() : initialSeconds;
    const now = Date.now();
    return { deadline: now + Math.max(0, seconds) * 1000, now };
  });
  const { deadline } = clock;

  useEffect(() => {
    if (deadline === null) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setClock((current) => (current.deadline === deadline ? { deadline, now } : current));
      if (now >= deadline) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  const start = useCallback((seconds: number) => {
    const now = Date.now();
    setClock({ deadline: now + Math.max(0, seconds) * 1000, now });
  }, []);
  const stop = useCallback(() => setClock({ deadline: null, now: 0 }), []);

  return { left: secondsUntil(clock.deadline, clock.now), active: clock.deadline !== null, start, stop };
}

/** A ref that says whether the component is still on screen, so a late answer does not set state of a closed sheet. */
export function useMountedRef() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
