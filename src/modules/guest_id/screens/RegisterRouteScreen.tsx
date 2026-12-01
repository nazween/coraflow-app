import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';

import { useIsSharedDevice } from '@/lib/auth';
import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { ErrorState, ForbiddenState, SkeletonRow, type ErrorLike } from '@/ui';

import { GateFrame } from '../components/GateFrame';
import { SharedPhonePanel } from '../components/SharedPhonePanel';
import { useBlockScreenCapture, useDeviceState } from '../hooks';
import { backToEntry, leave } from '../navigation';
import type { DeviceStatus } from '../schemas';
import { RegisterScreen } from './RegisterScreen';

/** The states in which this phone may register (again): none yet, or refused by an Admin. */
const MAY_REGISTER: readonly DeviceStatus[] = ['no_device', 'rejected', 'revoked'];

/**
 * /m/guest_id/register ("Register again" on the refused screen, or a link). It applies the same gates as the entry screen:
 * on a shared phone it says that Guest ID is not available and calls nothing, and without `guest_id.access` it shows the
 * "no access" card and calls nothing. Otherwise it reads `GET /guest-id/devices/me` once and shows the form only when the
 * phone has no registration or a refused one; a phone that is approved or pending goes to the entry screen instead, so a
 * registration never overwrites the secret of a phone that already has one.
 *
 * The decision is taken on the first answer only: after "Send code" the portal says `pending`, and a later refresh (a notice)
 * must not take the person away from the code boxes.
 */
export function RegisterRouteScreen() {
  useBlockScreenCapture();
  const shared = useIsSharedDevice();
  const canAccess = useCan('guest_id.access');
  const query = useDeviceState({ enabled: !shared && canAccess });
  const state = query.data;

  const [first, setFirst] = useState<DeviceStatus | null>(null);
  if (first === null && state !== undefined) setFirst(state.status);
  const decided = first ?? state?.status ?? null;
  const mayRegister = decided !== null && MAY_REGISTER.includes(decided);

  useEffect(() => {
    if (!shared && canAccess && decided !== null && !mayRegister) router.replace('/m/guest_id');
  }, [shared, canAccess, decided, mayRegister]);

  if (shared) {
    return (
      <GateFrame testID="guest-id-shared-screen">
        <SharedPhonePanel />
      </GateFrame>
    );
  }

  if (!canAccess || (isApiError(query.error) && query.error.status === 403)) {
    return (
      <GateFrame testID="guest-id-forbidden-screen">
        <ForbiddenState testID="guest-id-forbidden" action={{ label: 'Go back', onPress: leave }} />
      </GateFrame>
    );
  }

  if (mayRegister) return <RegisterScreen initialStep="form" onDone={backToEntry} />;

  if (decided === null && query.isError) {
    return (
      <GateFrame testID="guest-id-error-screen">
        <ErrorState
          testID="guest-id-error"
          title="Couldn't load Guest ID"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </GateFrame>
    );
  }

  if (decided === null && query.fetchStatus === 'paused') {
    return (
      <GateFrame testID="guest-id-offline-screen">
        <ErrorState
          testID="guest-id-offline"
          title="Couldn't load Guest ID"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </GateFrame>
    );
  }

  // Loading, or on the way to the entry screen.
  return (
    <GateFrame testID="guest-id-loading-screen">
      <SkeletonRow testID="guest-id-loading" count={3} lines={2} card />
    </GateFrame>
  );
}
