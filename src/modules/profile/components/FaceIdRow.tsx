import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import { isBiometricAvailable, isBiometricEnabled, setBiometricEnabled, useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { Row, Switch, toast } from '@/ui';

/** The capability that lets the person turn the unlock on (the foundation's `MeCapabilities`). */
export const BIOMETRIC_CAP = 'me.biometric';

/** What the phone calls it: Face ID on an iPhone, "biometric" where the sensor may be a finger or a face. */
const UNLOCK_NAME = Platform.OS === 'ios' ? 'Face ID' : 'Biometric';

export interface FaceIdUnlock {
  /** The row belongs on screen: the account has `me.biometric`, the phone has biometrics enrolled and is not shared. */
  visible: boolean;
  enabled: boolean;
  /** A change is being made. */
  busy: boolean;
  change: (next: boolean) => Promise<void>;
}

/**
 * The state behind "Face ID unlock" (AUTH-17): the lock that asks for the face or finger when the app comes back after a while.
 * The value is the auth core's own local setting (it belongs to the phone and no sign-out clears it).
 *
 * The row is visible only when all three hold: the account has `me.biometric`, the phone has biometrics enrolled, and the phone is
 * not in shared-device mode. Turning it on asks the phone once (the core does that) and the switch follows what the core answers,
 * so a refused check leaves it off and says so.
 */
export function useFaceIdUnlock(): FaceIdUnlock {
  const allowed = useCan(BIOMETRIC_CAP);
  const shared = useIsSharedDevice();
  const focused = useScreenFocus();
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Read on arrival and whenever the screen comes back: the person may have enrolled a face in Settings meanwhile.
  useEffect(() => {
    if (!focused || !allowed || shared) return;
    let alive = true;
    void (async () => {
      const [hardware, on] = await Promise.all([isBiometricAvailable(), isBiometricEnabled()]);
      if (!alive) return;
      setAvailable(hardware);
      setEnabled(on);
    })();
    return () => {
      alive = false;
    };
  }, [focused, allowed, shared]);

  const change = useCallback(async (next: boolean) => {
    setBusy(true);
    try {
      const result = await setBiometricEnabled(next);
      if (!mounted.current) return;
      setEnabled(result);
      if (next && !result) toast({ message: `${UNLOCK_NAME} unlock was not turned on.`, tone: 'info' });
    } catch {
      if (mounted.current) toast({ message: "Couldn't change that. Try again.", tone: 'danger' });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, []);

  return { visible: allowed && !shared && available, enabled, busy, change };
}

export interface FaceIdRowProps {
  enabled: boolean;
  busy: boolean;
  onChange: (next: boolean) => void;
}

/** The "Face ID unlock" row with its switch. It sits in the "On this phone" card of the Me tab (see PhoneSettings). */
export function FaceIdRow({ enabled, busy, onChange }: FaceIdRowProps) {
  const label = `${UNLOCK_NAME} unlock`;
  return (
    <Row
      testID="face-id-row"
      icon="faceid"
      title={label}
      subtitle={Platform.OS === 'ios' ? 'Unlock with your face instead of the PIN' : 'Unlock with your face or fingerprint instead of the PIN'}
      chevron={false}
      trailing={<Switch testID="face-id-switch" value={enabled} onChange={onChange} disabled={busy} accessibilityLabel={label} />}
    />
  );
}
