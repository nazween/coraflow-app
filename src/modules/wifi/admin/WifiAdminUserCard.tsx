/**
 * One person's WiFi code, for the approver (WIFI-07, WIFI-08, WIFI-09): the code (hidden until the approver shows it), its status,
 * the device limit and the devices online, "Reset code" and the MAC-lock switch. The screen `/m/wifi/admin/user/[staffId]` is this
 * card under a title; the employee profile of a later wave embeds the same card with `<WifiAdminUserCard staffId={...} />`.
 *
 * The code is somebody else's secret:
 *  - it starts hidden (ten dots, and no code in the view tree) every time the card opens, and hides again when the code changes;
 *  - it is kept in memory only: the query has `persist: false` and `gcTime: 0`, so it is gone when the card closes;
 *  - nothing here logs it.
 *
 * Reset and the MAC lock each ask first, say what they do (a new code, every device signed out), need a connection, and are never
 * queued. The portal applies them on site within about a minute: the card shows "Updating" and asks again every 5 seconds until the
 * status is active again.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError, type ApiMeta } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import type { ApiPage } from '@/lib/query';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Pill,
  Row,
  Skeleton,
  Spinner,
  Switch,
  Text,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { NeedsConnection } from '../components/NeedsConnection';
import { COPIED_MS, MASKED_CODE } from '../constants';
import { copyText } from '../copy';
import { changedAgo, plural } from '../format';
import { useNow } from '../useNow';
import { isRoutableStaffId, resetCodeById, resetUserCode, setMacLock } from './api';
import { WIFI_ADMIN_CAP } from './constants';
import { spokenAdminCode, statusLook } from './format';
import { wifiAdminKeys } from './keys';
import type { AdminUserCode } from './types';
import { useUserCode } from './useUserCode';

export interface WifiAdminUserCardProps {
  /** The staff ID of the person whose code this is. */
  staffId: string;
  /** Their name, when the caller knows it: it goes into the questions the confirmations ask. */
  name?: string | null;
  /**
   * What a person without `wifi.admin` sees (also when the server answers 403): nothing at all (the default, right for a card
   * inside a profile), or the no-access state (right for a screen of its own).
   */
  noAccess?: 'hide' | 'state';
  testID?: string;
}

type Client = ReturnType<typeof useQueryClient>;

/** Writes a change into the cached state of one person, keeping the envelope shape the query layer stores. */
function patchUser(client: Client, staffId: string, change: (state: AdminUserCode) => AdminUserCode): void {
  client.setQueryData<ApiPage<AdminUserCode, ApiMeta>>(wifiAdminKeys.user(staffId), (page) =>
    page ? { ...page, data: change(page.data) } : page,
  );
}

/** The loading look of the card: the eyebrow, a code line, a meta line and the two buttons' height, then three rows. */
export function WifiAdminUserCardSkeleton() {
  const { space } = useTheme();
  return (
    <Card testID="wifi-user-skeleton">
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Loading"
        accessibilityState={{ busy: true }}
        style={{ padding: space.lg, alignItems: 'center' }}
      >
        <Skeleton width={80} height={13} />
        <View style={{ height: space.md }} />
        <Skeleton width={200} height={34} />
        <View style={{ height: space.md }} />
        <Skeleton width={150} height={12} />
        <View style={{ height: space.lg }} />
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: space.md - 2 }}>
          <Skeleton height={54} radius={27} style={{ flex: 1 }} />
          <Skeleton width={96} height={54} radius={27} />
        </View>
      </View>
    </Card>
  );
}

/** The code at reading size, or ten dots while it is hidden. One accessibility element: "Code hidden" or the code in words. */
function AdminCodeLine({ code, hidden, dimmed }: { code: string | null; hidden: boolean; dimmed: boolean }) {
  if (code === null) {
    return (
      <Text testID="wifi-user-code" role="subhead" tone="muted" style={{ textAlign: 'center' }}>
        No code to show yet
      </Text>
    );
  }
  return (
    <View
      testID="wifi-user-code"
      accessible
      accessibilityRole="text"
      accessibilityLabel={hidden ? 'Code hidden' : spokenAdminCode(code)}
      style={{ alignItems: 'center', opacity: dimmed ? 0.35 : 1 }}
    >
      {/* While hidden the code is not in the view tree at all: only the dots are. */}
      <Text role="title" tone="lagoon" tabular style={{ textAlign: 'center' }} importantForAccessibility="no">
        {hidden ? MASKED_CODE : code}
      </Text>
    </View>
  );
}

export function WifiAdminUserCard({ staffId, name = null, noAccess = 'hide', testID = 'wifi-user-card' }: WifiAdminUserCardProps) {
  const { space } = useTheme();
  const canAdmin = useCan(WIFI_ADMIN_CAP);
  const online = useIsOnline();
  const client = useQueryClient();
  const now = useNow();
  const user = useUserCode(staffId, canAdmin);
  const { state, query, pending, waitExpired, restartWait, refresh } = user;

  // The code the approver chose to show. Showing is tied to that code: a new code is hidden again.
  const [revealed, setRevealed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });

  const code = state?.code ?? null;
  const hidden = code === null || revealed !== code;

  const onCopy = useCallback(async () => {
    if (code === null) return;
    const result = await copyText(code);
    if (!mounted.current) return;
    if (result === 'copied') {
      haptic('success');
      toast({ message: 'Code copied' });
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => {
        if (mounted.current) setCopied(false);
      }, COPIED_MS);
    } else if (result === 'failed') {
      toast({ message: "Couldn't copy the code.", tone: 'danger' });
    }
    // 'shared': the system share sheet is open and the approver picks "Copy" there; nothing is claimed.
  }, [code]);

  // --- the two changes ----------------------------------------------------------------------------------------------------

  /** Runs one write: one at a time, with the connection checked, the answer turned into "Updating" and the error into a sentence. */
  const write = useCallback(
    async (send: () => Promise<void>, applied: (current: AdminUserCode) => AdminUserCode) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        await send();
        // Reads that were already on their way may carry the old status: drop them, then show the new one at once.
        await client.cancelQueries({ queryKey: wifiAdminKeys.user(staffId) });
        patchUser(client, staffId, applied);
        restartWait();
        void refresh();
      } catch (error) {
        haptic('error');
        toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
        // A refusal means the picture is old (a change is already in progress): read it again.
        if (isApiError(error) && (error.isValidation() || error.isConflict() || error.isNotFound())) void refresh();
      } finally {
        busyRef.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [client, staffId, refresh, restartWait],
  );

  const reset = useCallback(() => {
    const id = latest.current?.id ?? null;
    void write(
      () => (id !== null ? resetCodeById(id) : resetUserCode(staffId)),
      (value) => ({ ...value, exists: true, status: 'pending_sync' }),
    );
  }, [staffId, write]);

  const resetWithConfirm = useCallback(() => {
    requireOnline(
      () => {
        void confirm({
          title: name ? `Reset ${name}’s WiFi code?` : 'Reset this WiFi code?',
          message: 'Every device using the old code is signed out, and a new code is made. This takes about a minute.',
          confirmLabel: 'Reset code',
          destructive: true,
        }).then((sure) => {
          if (!sure) return;
          haptic('warning');
          reset();
        });
      },
      { toast },
    );
  }, [name, reset]);

  const create = useCallback(() => {
    requireOnline(reset, { toast });
  }, [reset]);

  const changeMacLock = useCallback(
    (next: boolean) => {
      requireOnline(
        () => {
          const id = latest.current?.id ?? null;
          if (id === null) return;
          const word = next ? 'on' : 'off';
          void confirm({
            title: `Turn MAC lock ${word}?`,
            message: `Turning it ${word} issues a new code and signs every device out.`,
            confirmLabel: `Turn ${word}`,
            destructive: true,
          }).then((sure) => {
            if (!sure) return;
            haptic('warning');
            void write(
              async () => {
                await setMacLock(id, next);
              },
              (value) => ({ ...value, macLock: next, status: 'pending_sync' }),
            );
          });
        },
        { toast },
      );
    },
    [write],
  );

  // --- what to show -------------------------------------------------------------------------------------------------------

  const serverRefused = isApiError(query.error) && query.error.isForbidden();
  if (!canAdmin || (state === undefined && serverRefused)) {
    return noAccess === 'state' ? <ForbiddenState testID="wifi-user-forbidden" /> : null;
  }

  if (!isRoutableStaffId(staffId) || (state === undefined && isApiError(query.error) && query.error.isNotFound())) {
    return (
      <EmptyState
        testID="wifi-user-missing"
        icon="search"
        tone="fill"
        title="We couldn't find that person"
        message="Check the staff ID and try again."
      />
    );
  }

  if (state === undefined) {
    const paused = query.fetchStatus === 'paused';
    if (query.isError || (paused && !query.isFetching)) {
      return (
        <ErrorState
          testID="wifi-user-error"
          title="Couldn't load this code"
          error={paused && !query.isError ? { code: 'network', status: 0 } : (query.error as ErrorLike)}
          onRetry={() => void refresh()}
          retrying={query.isFetching && !paused}
        />
      );
    }
    return <WifiAdminUserCardSkeleton />;
  }

  const offline = !online;

  if (!state.exists) {
    return (
      <Card testID={testID}>
        <View style={{ padding: space.lg, alignItems: 'center', gap: space.sm }}>
          <Text role="title2" tone="lagoon" style={{ textAlign: 'center' }}>
            No code yet
          </Text>
          <Text role="subhead" tone="muted" style={{ textAlign: 'center', marginBottom: space.md }}>
            {`${staffId.trim()} signs in with their staff ID until a code is made.`}
          </Text>
          <NeedsConnection offline={offline} style={{ alignSelf: 'stretch' }}>
            <Button
              testID="wifi-user-create"
              label="Create code"
              block
              loading={busy}
              loadingLabel="Creating…"
              disabled={offline}
              onPress={create}
            />
          </NeedsConnection>
        </View>
      </Card>
    );
  }

  const look = statusLook(state.status);
  const blocked = pending || busy;
  const meta = changedAgo(state.lastRotatedAt, now);
  const limit = state.deviceLimit;

  return (
    <View testID={testID} style={{ gap: space.lg }}>
      <Card testID="wifi-user-code-card">
        <View style={{ paddingTop: space.xl, paddingHorizontal: space.lg, paddingBottom: space.lg, alignItems: 'center' }}>
          <Text role="caption" tone="muted" style={{ letterSpacing: 0.65, marginBottom: space.md }}>
            WIFI CODE
          </Text>

          <AdminCodeLine code={code} hidden={hidden} dimmed={pending} />

          {pending ? (
            <View
              testID="wifi-user-updating"
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={
                waitExpired ? 'Updating the code. This is taking longer than usual.' : 'Updating the code. Usually under a minute.'
              }
              accessibilityLiveRegion="polite"
              accessibilityState={{ busy: true }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md }}
            >
              <Spinner size={18} thickness={2} />
              <View style={{ flexShrink: 1 }}>
                <Text role="subhead" tone="lagoon">
                  Updating the code…
                </Text>
                <Text role="caption" tone="muted">
                  {waitExpired ? 'This is taking longer than usual. Pull down to check again.' : 'Usually under a minute.'}
                </Text>
              </View>
            </View>
          ) : meta !== '' ? (
            <Text role="caption" tone="muted" style={{ marginTop: space.sm, textAlign: 'center' }}>
              {meta}
            </Text>
          ) : null}

          {state.status === 'failed' && !pending ? (
            <View style={{ alignSelf: 'stretch', marginTop: space.lg }}>
              <NeedsConnection offline={offline}>
                <Banner
                  testID="wifi-user-failed"
                  tone="danger"
                  title="The last change didn't go through"
                  message={state.error ?? 'Try again, or reset the code.'}
                  action={{ label: 'Try again', onPress: resetWithConfirm, disabled: offline || busy }}
                />
              </NeedsConnection>
            </View>
          ) : null}

          {code !== null ? (
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', gap: space.md - 2, marginTop: space.lg }}>
              <Button
                testID="wifi-user-copy"
                label={copied ? 'Copied' : 'Copy code'}
                icon={copied ? 'check' : 'copy'}
                disabled={pending}
                onPress={() => void onCopy()}
                style={{ flexGrow: 1, flexBasis: 150 }}
              />
              <Button
                testID="wifi-user-toggle"
                label={hidden ? 'Show' : 'Hide'}
                icon={hidden ? 'eye' : 'eye-off'}
                variant="secondary"
                accessibilityLabel={hidden ? 'Show code' : 'Hide code'}
                onPress={() => {
                  haptic('selection');
                  setRevealed(hidden ? code : null);
                }}
              />
            </View>
          ) : null}
        </View>
      </Card>

      <Card testID="wifi-user-details-card">
        <Row
          testID="wifi-user-status"
          icon="info"
          title="Status"
          trailing={<Pill label={look.label} icon={look.icon} tone={look.tone} />}
          chevron={false}
        />
        <Row
          testID="wifi-user-limit"
          icon="phone"
          title="Device limit"
          value={limit === null ? '–' : plural(limit, 'device')}
          chevron={false}
        />
        <Row testID="wifi-user-online" icon="wifi" title="Devices online" value={String(state.devicesOnline)} chevron={false} />
        <NeedsConnection key="reset" offline={offline && !blocked}>
          <Row
            testID="wifi-user-reset"
            icon="refresh"
            title="Reset code"
            subtitle={pending ? 'Change in progress' : 'Signs every device out and makes a new code'}
            disabled={offline || blocked}
            onPress={resetWithConfirm}
          />
        </NeedsConnection>
        {state.id !== null ? (
          <NeedsConnection key="mac" offline={offline && !blocked}>
            <Row
              testID="wifi-user-mac"
              icon="lock"
              title="MAC lock"
              subtitle="Changing it issues a new code and signs every device out"
              chevron={false}
              trailing={
                <Switch
                  testID="wifi-user-mac-switch"
                  value={state.macLock}
                  onChange={changeMacLock}
                  accessibilityLabel="MAC lock"
                  disabled={offline || blocked}
                />
              }
            />
          </NeedsConnection>
        ) : null}
      </Card>
    </View>
  );
}
