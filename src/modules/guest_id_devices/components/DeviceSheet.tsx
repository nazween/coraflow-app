import React from 'react';
import { View } from 'react-native';

import { formatDateTime } from '@/features/datetime/mvt';
import { Button, Card, Row, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { useBlockScreenCapture } from '../hooks';
import type { DeviceAction } from '../api';
import type { GuestDevice } from '../schemas';
import { EmailPill, statusWord } from './DeviceRow';

export interface DeviceSheetProps {
  visible: boolean;
  /** The device that was opened; null when none. The screen keeps it in step with the list, so a refresh changes the buttons. */
  device: GuestDevice | null;
  /** The phone has a connection. Every action needs one. */
  online: boolean;
  /** The action that is being sent, or null. */
  busy: DeviceAction | null;
  opener?: SheetProps['opener'];
  onClose: () => void;
  onApprove: (device: GuestDevice) => void;
  onReject: (device: GuestDevice) => void;
  onRevoke: (device: GuestDevice) => void;
}

/** Why Approve is grey, in words: an unverified device first, then the missing connection. Null when it is available. */
export function approveBlocker(device: GuestDevice, online: boolean): string | null {
  if (!device.email_verified) return 'The owner has not entered the emailed code yet. You can approve after that.';
  if (!online) return 'Needs a connection';
  return null;
}

function when(value: string | null): string {
  if (value === null) return '—';
  const pretty = formatDateTime(value);
  return pretty !== '' ? pretty : value;
}

/**
 * One device opened: who owns it, whether the e-mail was verified, when it was asked for, approved and last used, and the
 * actions its state allows (wave D 5.7): a pending device can be approved or rejected, an approved one revoked, and a closed
 * one has none. Reject and Revoke ask first; the screen does that. The body blocks screenshots, because the sheet is drawn by
 * the app's sheet host, above the screen.
 */
export function DeviceSheet({ visible, device, online, busy, opener, onClose, onApprove, onReject, onRevoke }: DeviceSheetProps) {
  return (
    <Sheet
      visible={visible && device !== null}
      onClose={onClose}
      title={device ? device.device_name || 'Phone' : 'Phone'}
      subtitle={device ? statusWord(device.status) : undefined}
      detents={['fit', 'large']}
      opener={opener}
    >
      {device ? (
        <DeviceSheetBody device={device} online={online} busy={busy} onApprove={onApprove} onReject={onReject} onRevoke={onRevoke} />
      ) : null}
    </Sheet>
  );
}

interface BodyProps {
  device: GuestDevice;
  online: boolean;
  busy: DeviceAction | null;
  onApprove: (device: GuestDevice) => void;
  onReject: (device: GuestDevice) => void;
  onRevoke: (device: GuestDevice) => void;
}

function DeviceSheetBody({ device, online, busy, onApprove, onReject, onRevoke }: BodyProps) {
  const { space } = useTheme();
  useBlockScreenCapture();

  const blocker = approveBlocker(device, online);
  const sending = busy !== null;

  return (
    <View testID="guest-device-sheet" style={{ gap: space.lg, paddingBottom: space.xl }}>
      <Card>
        <Row title="Owner" value={device.user?.name || '—'} />
        <Row title="Staff ID" value={device.user?.staff_id || '—'} />
        <Row title="Department" value={device.user?.department || '—'} />
        <Row title="Email" trailing={<EmailPill verified={device.email_verified} testID="guest-device-sheet-email" />} chevron={false} />
        <Row title="Asked for" value={when(device.created_at)} />
        {device.approved_at !== null ? (
          <Row
            title="Approved"
            value={when(device.approved_at)}
            subtitle={device.approved_by?.name ? `by ${device.approved_by.name}` : undefined}
          />
        ) : null}
        <Row title="Last used" value={when(device.last_used_at)} />
      </Card>

      {device.status === 'pending' ? (
        <View style={{ gap: space.sm }}>
          <Button
            testID="guest-device-approve"
            label="Approve"
            loading={busy === 'approve'}
            loadingLabel="Approving…"
            disabled={blocker !== null || (sending && busy !== 'approve')}
            block
            onPress={() => onApprove(device)}
          />
          {blocker ? (
            <Text role="caption" tone="muted" testID="guest-device-approve-reason" style={{ textAlign: 'center' }}>
              {blocker}
            </Text>
          ) : null}
          <Button
            testID="guest-device-reject"
            label="Reject"
            variant="danger"
            loading={busy === 'reject'}
            loadingLabel="Rejecting…"
            disabled={!online || (sending && busy !== 'reject')}
            block
            onPress={() => onReject(device)}
          />
        </View>
      ) : null}

      {device.status === 'approved' ? (
        <Button
          testID="guest-device-revoke"
          label="Revoke"
          variant="danger"
          loading={busy === 'revoke'}
          loadingLabel="Revoking…"
          disabled={!online || (sending && busy !== 'revoke')}
          block
          onPress={() => onRevoke(device)}
        />
      ) : null}

      {device.status === 'rejected' || device.status === 'revoked' ? (
        <Text role="subhead" tone="muted" testID="guest-device-closed-note" style={{ textAlign: 'center' }}>
          This phone cannot open Guest ID. Its owner can register it again.
        </Text>
      ) : null}

      {!online && device.status !== 'rejected' && device.status !== 'revoked' ? (
        <Text role="caption" tone="muted" testID="guest-device-offline-note" style={{ textAlign: 'center' }}>
          Offline · devices can&apos;t be changed
        </Text>
      ) : null}
    </View>
  );
}
