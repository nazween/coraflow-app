import React from 'react';

import { useIsSharedDevice } from '@/lib/auth';
import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { ErrorState, ForbiddenState, SkeletonRow, type ErrorLike } from '@/ui';

import { GateFrame } from '../components/GateFrame';
import { SharedPhonePanel } from '../components/SharedPhonePanel';
import { useBlockScreenCapture, useDeviceState, useStaffId } from '../hooks';
import { leave } from '../navigation';
import { GuestsScreen } from './GuestsScreen';
import { RefusedScreen } from './RefusedScreen';
import { RegisterScreen } from './RegisterScreen';
import { WaitingScreen } from './WaitingScreen';

/**
 * /m/guest_id: reads `GET /guest-id/devices/me` and shows exactly one of Register, Enter code, Waiting, Refused or Guests
 * (acceptance 3). On a shared phone it says that Guest ID is not available and calls no endpoint. A person without
 * `guest_id.access` gets the "no access" card and no call either.
 *
 *   no_device                       Register      the consent text, the phone name, "Send code"
 *   pending, email not verified     Enter code    the six boxes for the e-mailed code
 *   pending, email verified         Waiting       refreshed on a notice and every 15 s while visible
 *   rejected, revoked               Refused       "Register again"
 *   approved                        Guests        the date, the occupancy, the list and the ID photos
 *
 * An Admin (guest_id_devices.access) also sees the row "Devices waiting for approval" in every state.
 */
export function GateScreen() {
  useBlockScreenCapture();
  const shared = useIsSharedDevice();
  const canAccess = useCan('guest_id.access');
  const staffId = useStaffId();
  const query = useDeviceState({ enabled: !shared && canAccess });
  const state = query.data;

  if (shared) {
    return (
      <GateFrame testID="guest-id-shared-screen">
        <SharedPhonePanel />
      </GateFrame>
    );
  }

  const forbidden = !canAccess || (isApiError(query.error) && query.error.status === 403);
  if (forbidden) {
    return (
      <GateFrame testID="guest-id-forbidden-screen">
        <ForbiddenState testID="guest-id-forbidden" action={{ label: 'Go back', onPress: leave }} />
      </GateFrame>
    );
  }

  if (state === undefined) {
    if (query.isError) {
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
    if (query.fetchStatus === 'paused') {
      // Offline with nothing to show: the query waits for a connection, so say so instead of a skeleton that never ends.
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
    return (
      <GateFrame testID="guest-id-loading-screen">
        <SkeletonRow testID="guest-id-loading" count={3} lines={2} card />
      </GateFrame>
    );
  }

  switch (state.status) {
    case 'approved':
      return <GuestsScreen staffId={staffId} />;
    case 'pending':
      if (state.email_verified) {
        return (
          <WaitingScreen
            deviceName={state.device?.name ?? null}
            checking={query.isFetching}
            onCheck={() => void query.refetch()}
          />
        );
      }
      return <RegisterScreen key="register" initialStep="code" />;
    case 'rejected':
    case 'revoked':
      return <RefusedScreen status={state.status} />;
    default:
      return <RegisterScreen key="register" initialStep="form" />;
  }
}
