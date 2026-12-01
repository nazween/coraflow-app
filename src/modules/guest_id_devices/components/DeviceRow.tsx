import React from 'react';

import { IconCircle, Pill, Row } from '@/ui';

import { ownerLine, type GuestDevice } from '../schemas';

/** The e-mail state of a device as a word and an icon, never colour alone. */
export function EmailPill({ verified, testID }: { verified: boolean; testID?: string }) {
  return (
    <Pill
      testID={testID}
      label={verified ? 'Email verified' : 'Not verified'}
      icon={verified ? 'check-circle' : 'alert'}
      tone={verified ? 'teal' : 'coral'}
    />
  );
}

const STATUS_WORDS: Record<GuestDevice['status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  revoked: 'Revoked',
};

export function statusWord(status: GuestDevice['status']): string {
  return STATUS_WORDS[status];
}

export interface DeviceRowProps {
  device: GuestDevice;
  onPress: (device: GuestDevice) => void;
}

/**
 * One device of the list: its name, "owner · department", and whether the owner verified the e-mailed code. A device that was
 * rejected or revoked also says which, on the right.
 */
export function DeviceRow({ device, onPress }: DeviceRowProps) {
  const closed = device.status === 'rejected' || device.status === 'revoked';
  const name = device.device_name.trim() === '' ? '—' : device.device_name;
  return (
    <Row
      testID={`guest-device-${device.id}`}
      leading={<IconCircle icon="phone" tone={device.status === 'approved' ? 'teal' : device.status === 'pending' ? 'sand' : 'fill'} />}
      title={name}
      subtitle={ownerLine(device)}
      value={closed ? statusWord(device.status) : undefined}
      trailing={<EmailPill verified={device.email_verified} />}
      accessibilityLabel={`${name}, ${ownerLine(device)}, ${statusWord(device.status)}, ${device.email_verified ? 'email verified' : 'email not verified'}`}
      onPress={() => onPress(device)}
    />
  );
}
