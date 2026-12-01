import React from 'react';

import { formatDate } from '@/lib/format';
import { Card, Group, Pill, Row, Section, type IconName, type PillTone } from '@/ui';

import type { PinState, PinStatus } from '../schemas';
import { ActionBar, ActionButton, Reason, type ControlProps } from './parts';

const PILL: Record<PinStatus, { label: string; icon: IconName; tone: PillTone }> = {
  off: { label: 'Off', icon: 'slash', tone: 'grey' },
  on: { label: 'On', icon: 'check-circle', tone: 'teal' },
  locked: { label: 'Locked', icon: 'lock', tone: 'danger' },
  reset: { label: 'Reset', icon: 'refresh', tone: 'coral' },
};

/** "1 trusted phone", "2 trusted phones", "0 trusted phones". */
export function trustedPhonesLabel(count: number): string {
  return `${count} trusted ${count === 1 ? 'phone' : 'phones'}`;
}

/** The second line of the status row: when it was set, or what the person has to do. */
export function pinDetail(pin: PinState): string {
  const set = pin.set_at ? formatDate(pin.set_at) : '';
  switch (pin.status) {
    case 'off':
      return 'No PIN is set';
    case 'on':
      return set ? `Set ${set}` : 'A PIN is set';
    case 'locked':
      return set ? `Locked after too many wrong tries. Set ${set}` : 'Locked after too many wrong tries';
    case 'reset':
      return 'Reset. They choose a new PIN at their next password sign-in';
  }
}

export interface PinCardProps extends ControlProps {
  pin: PinState;
  canUsePin: boolean;
}

/**
 * The PIN card (SIGN-01 to SIGN-03): the status with a Pill (icon and word), when the PIN was set, how many phones the
 * person trusts, and Reset PIN and Remove PIN. The buttons are hidden, with a one-line reason, for a shared account
 * (`can_use_pin` false) and while there is no PIN (status Off).
 */
export function PinCard({ pin, canUsePin, ...controls }: PinCardProps) {
  const pill = PILL[pin.status];
  const reason = !canUsePin ? 'This shared account cannot use a PIN' : pin.status === 'off' ? 'This person has no PIN to reset or remove' : null;

  return (
    <Group testID="signin-pin-group">
      <Section title="PIN" variant="small">
        <Card testID="signin-pin-card">
          <Row
            testID="signin-pin-status"
            icon="dialpad"
            title="PIN status"
            subtitle={pinDetail(pin)}
            trailing={<Pill testID="signin-pin-pill" tone={pill.tone} icon={pill.icon} label={pill.label} />}
          />
          {canUsePin ? <Row testID="signin-pin-devices" icon="phone" title={trustedPhonesLabel(pin.devices)} /> : null}
          {reason ? (
            <Reason testID="signin-pin-reason">{reason}</Reason>
          ) : (
            <ActionBar testID="signin-pin-actions">
              <ActionButton testID="signin-pin-reset" action={{ kind: 'pin-reset' }} label="Reset PIN" icon="refresh" {...controls} />
              <ActionButton testID="signin-pin-remove" action={{ kind: 'pin-remove' }} label="Remove PIN" icon="x" {...controls} />
            </ActionBar>
          )}
        </Card>
      </Section>
    </Group>
  );
}
