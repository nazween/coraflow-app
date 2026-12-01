import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice, useApiQuery, type CursorPageMeta } from '@/lib/query';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Screen,
  Section,
  SkeletonRow,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { changeDevice, fetchDevices, isStateConflict, type DeviceAction } from '../api';
import { DeviceRow } from '../components/DeviceRow';
import { DeviceSheet } from '../components/DeviceSheet';
import { useBlockScreenCapture } from '../hooks';
import { devicesListKey } from '../keys';
import { groupDevices, type GuestDevice } from '../schemas';

/** Back to where the screen was opened from; with nothing under it (a link or a push), to the Home tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/home');
}

/** What each action says in the toast when it worked. */
const DONE: Record<DeviceAction, (name: string) => string> = {
  approve: (name) => `Approved ${name}`,
  reject: (name) => `Rejected ${name}`,
  revoke: (name) => `Revoked ${name}`,
};

/**
 * The Admin list of Guest ID phones (GID-07 to GID-10): sections Pending, Approved, and Rejected and revoked. Each row shows the
 * phone's name, "owner · department" and whether the owner verified the e-mailed code; a row opens a sheet with the details and
 * the actions its state allows.
 *
 * Every change needs a connection: the controls are grey while offline and the saved list stays readable. Approve is grey, with
 * the reason under it, for a phone whose owner never entered the code. Reject and Revoke ask first. When the portal refuses
 * with a 409 (another Admin acted first, or the e-mail is still unverified) the list is refreshed and the portal's own sentence
 * is shown. Needs `guest_id_devices.access`; without it nothing is requested.
 */
export function DevicesScreen() {
  useBlockScreenCapture();
  const allowed = useCan('guest_id_devices.access');
  const online = useIsOnline();
  const client = useQueryClient();
  const { space } = useTheme();

  const query = useApiQuery<GuestDevice[], CursorPageMeta, GuestDevice[]>(
    devicesListKey(),
    async ({ signal }) => ({ data: await fetchDevices(signal) }),
    { enabled: allowed, persist: false, select: (page) => page.data },
  );

  // The device of the sheet stays after the sheet closes, so the content does not vanish during the sheet's exit.
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState<DeviceAction | null>(null);
  const sending = useRef(false);
  const rowRefs = useRef(new Map<number, View | null>());
  const openedFrom = useRef<number | null>(null);

  const devices = query.data;
  const sections = useMemo(() => (devices ? groupDevices(devices) : undefined), [devices]);
  // The sheet shows the device as the list has it now, so a refresh after a conflict changes its buttons.
  const picked = pickedId !== null ? (devices?.find((device) => device.id === pickedId) ?? null) : null;
  // Where focus returns when the sheet closes: the row of the device that was opened, looked up when it is needed (the row may
  // have moved to another section, and so been mounted again, since the sheet opened).
  const opener = useMemo(
    () => ({
      get current() {
        return openedFrom.current !== null ? (rowRefs.current.get(openedFrom.current) ?? null) : null;
      },
    }),
    [],
  );

  const refresh = () => {
    void invalidateForNotice(client, [devicesListKey()]);
  };

  const run = async (action: DeviceAction, device: GuestDevice): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    setBusy(action);
    try {
      const updated = await changeDevice(device.id, action);
      client.setQueryData(devicesListKey(), (previous: { data: GuestDevice[]; meta: object } | undefined) =>
        previous ? { ...previous, data: previous.data.map((row) => (row.id === updated.id ? updated : row)) } : previous,
      );
      haptic('success');
      toast({ message: DONE[action](device.device_name || 'the phone') });
      refresh();
      setSheetOpen(false);
    } catch (error) {
      if (isStateConflict(error)) {
        // Someone else acted first, or the e-mail was never verified: show the list as it is now, and say what the portal says.
        toast({ message: (error as Error).message, tone: 'danger' });
        refresh();
      } else if (isApiError(error) && error.isNotFound()) {
        toast({ message: 'That phone was already removed.', tone: 'info' });
        setSheetOpen(false);
        refresh();
      } else {
        haptic('error');
        toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
      }
    } finally {
      sending.current = false;
      setBusy(null);
    }
  };

  const ask = async (action: 'reject' | 'revoke', device: GuestDevice): Promise<void> => {
    const name = device.device_name || 'this phone';
    const sure = await confirm({
      title: action === 'reject' ? `Reject ${name}?` : `Revoke ${name}?`,
      message:
        action === 'reject'
          ? 'It will not be able to open Guest ID. Its owner can register it again.'
          : 'It will stop seeing guests at once. Its owner can register it again.',
      confirmLabel: action === 'reject' ? 'Reject' : 'Revoke',
      destructive: true,
    });
    if (sure) await run(action, device);
  };

  // --- what to show -----------------------------------------------------------------------------------------------

  const forbidden = !allowed || (isApiError(query.error) && query.error.isForbidden());

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState testID="guest-devices-forbidden" action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (sections === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="guest-devices-error"
          title="Couldn't load the phones"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (sections === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <Group>
        <ErrorState
          testID="guest-devices-offline-empty"
          title="Couldn't load the phones"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (sections === undefined) {
    body = (
      <Group testID="guest-devices-loading">
        <Card>
          <SkeletonRow count={4} lines={2} />
        </Card>
      </Group>
    );
  } else if (sections.length === 0) {
    body = (
      <Group>
        <EmptyState
          testID="guest-devices-empty"
          icon="tablet"
          tone="fill"
          title="No phones yet"
          message="Phones appear here when someone registers one for Guest ID."
        />
      </Group>
    );
  } else {
    body = (
      <>
        {sections.map((section) => (
          <Group key={section.key} testID={`guest-devices-section-${section.key}`}>
            <Section title={section.title} aside={String(section.devices.length)}>
              <Card>
                {section.devices.map((device) => (
                  <View
                    key={device.id}
                    ref={(node) => {
                      if (node) rowRefs.current.set(device.id, node);
                      else rowRefs.current.delete(device.id);
                    }}
                    collapsable={false}
                  >
                    <DeviceRow
                      device={device}
                      onPress={(row) => {
                        openedFrom.current = row.id;
                        setPickedId(row.id);
                        setSheetOpen(true);
                      }}
                    />
                  </View>
                ))}
              </Card>
            </Section>
          </Group>
        ))}
      </>
    );
  }

  return (
    <>
      <Screen
        testID="guest-devices-screen"
        navBar={<NavBar title="Guest ID devices" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}
        onRefresh={forbidden ? undefined : () => query.refetch()}
      >
        {!forbidden && !online ? (
          <Group>
            <View style={{ gap: space.md }}>
              <Banner
                testID="guest-devices-offline"
                tone="warn"
                icon="cloud-off"
                title="Offline · devices can't be changed"
                message={devices !== undefined ? 'You can still read the saved list.' : undefined}
              />
            </View>
          </Group>
        ) : null}
        {body}
      </Screen>

      {forbidden ? null : (
        <DeviceSheet
          visible={sheetOpen}
          device={picked}
          online={online}
          busy={busy}
          opener={opener}
          onClose={() => setSheetOpen(false)}
          onApprove={(device) => requireOnline(() => void run('approve', device), { toast })}
          onReject={(device) => requireOnline(() => void ask('reject', device), { toast })}
          onRevoke={(device) => requireOnline(() => void ask('revoke', device), { toast })}
        />
      )}
    </>
  );
}
