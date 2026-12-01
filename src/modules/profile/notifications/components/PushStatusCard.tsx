import React from 'react';

import type { PermissionState } from '@/lib/push';
import { Button, Card, Row, Spinner, useTheme, type IconCircleTone, type IconName } from '@/ui';

import { ACTION_ALLOW, ACTION_OPEN_SETTINGS, pushStatusLabel } from '../copy';

export interface PushStatusCardProps {
  /** `undefined` while the phone has not answered yet. */
  permission: PermissionState | null | undefined;
  /** The system prompt or the registration is running. */
  busy: boolean;
  onAllow: () => void;
  onOpenSettings: () => void;
}

const LOOK: Record<'granted' | 'denied' | 'undetermined' | 'unknown', { icon: IconName; tone: IconCircleTone }> = {
  granted: { icon: 'check-circle', tone: 'teal' },
  denied: { icon: 'alert', tone: 'sand' },
  undetermined: { icon: 'bell', tone: 'fill' },
  unknown: { icon: 'info', tone: 'fill' },
};

/**
 * The push permission of this phone as one row: a word for where it stands ("On", "Off in iPhone Settings", "Not allowed yet"),
 * an icon that says it a second way, and the one button that fixes it: "Open Settings" when it is off in the phone's Settings,
 * "Allow" when the person has never been asked. When it is on there is no button.
 */
export function PushStatusCard({ permission, busy, onAllow, onOpenSettings }: PushStatusCardProps) {
  const { color } = useTheme();

  if (permission === undefined) {
    return (
      <Card testID="push-status-card">
        <Row
          testID="push-status-row"
          icon="bell"
          title="Push notifications"
          subtitle="Checking"
          accessibilityLabel="Push notifications, checking"
          trailing={<Spinner size={16} thickness={2} color={color.muted} />}
        />
      </Card>
    );
  }

  const look = LOOK[permission ?? 'unknown'];
  const status = pushStatusLabel(permission);
  const action =
    permission === 'denied' ? (
      <Button testID="push-open-settings" size="sm" variant="tinted" label={ACTION_OPEN_SETTINGS} onPress={onOpenSettings} />
    ) : permission === 'undetermined' ? (
      <Button
        testID="push-allow"
        size="sm"
        variant="tinted"
        label={ACTION_ALLOW}
        onPress={onAllow}
        loading={busy}
        accessibilityHint="Asks your phone to let CoraFlow send notifications"
      />
    ) : null;

  return (
    <Card testID="push-status-card">
      <Row
        testID="push-status-row"
        icon={look.icon}
        iconTone={look.tone}
        title="Push notifications"
        subtitle={status}
        accessibilityLabel={`Push notifications, ${status}`}
        trailing={action}
      />
    </Card>
  );
}
