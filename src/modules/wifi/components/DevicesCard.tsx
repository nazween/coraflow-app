import React from 'react';
import { View } from 'react-native';

import { CollapsingItem } from '@/features/workflow';
import { Card, Group, IconCircle, Section, Skeleton, SkeletonRow, Text, useTheme, type SheetProps } from '@/ui';

import { slotsText, worksOnText } from '../format';
import type { WifiDevice, WifiState } from '../types';
import { DevicePips } from './DevicePips';
import { DeviceRow } from './DeviceRow';
import { useLeavingRows } from './useLeavingRows';

export interface DevicesCardProps {
  state: WifiState;
  offline: boolean;
  now: number;
  /** The label of the small refresh button in the heading: "Just now", "Updating…". */
  refreshLabel: string;
  onRefresh: () => void;
  onSignOut: (device: WifiDevice, opener: SheetProps['opener']) => void;
}

const FOOT_NOTE =
  'The list refreshes about once a minute. Signing a device out ends its connection. To stop it for good, reset your code.';

/** The row of the card with the count and the pips: ".slots", at least 64 pt high. */
function SlotsRow({ used, limit }: { used: number; limit: number }) {
  const { space } = useTheme();
  return (
    <View
      testID="wifi-slots"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg, minHeight: 64 }}
    >
      <View style={{ flex: 1, minWidth: 0 }} accessible accessibilityLabel={`${slotsText(used, limit)}. ${worksOnText(limit)}`}>
        <Text role="body" tone="text">
          {slotsText(used, limit)}
        </Text>
        <Text role="caption" tone="muted">
          {worksOnText(limit)}
        </Text>
      </View>
      <DevicePips used={used} limit={limit} />
    </View>
  );
}

/** "No devices online": nothing is signed in on the code. */
function NoDevices() {
  const { space } = useTheme();
  return (
    <View testID="wifi-no-devices" style={{ alignItems: 'center', gap: space.sm, padding: space.xl }}>
      <IconCircle icon="wifi" tone="sky" size="lg" />
      <Text role="section" tone="lagoon" style={{ textAlign: 'center' }}>
        No devices online
      </Text>
      <Text role="subhead" tone="muted" style={{ textAlign: 'center' }}>
        Join Freedom with your code. The device shows up here within a minute.
      </Text>
    </View>
  );
}

/**
 * The Devices block: the heading with its refresh button, the count with its pips ("2 of 2 in use"), a row for every device
 * and the note about the refresh rate. A device that leaves folds away and its pip empties.
 */
export function DevicesCard({ state, offline, now, refreshLabel, onRefresh, onSignOut }: DevicesCardProps) {
  const { rows, drop } = useLeavingRows(state.devices);

  return (
    <Group footer={FOOT_NOTE}>
      <Section title="Devices" action={{ label: refreshLabel, icon: 'refresh', onPress: onRefresh }}>
        <Card testID="wifi-devices-card">
          <SlotsRow used={state.devicesUsed} limit={state.deviceLimit} />
          {rows.length === 0 ? (
            <NoDevices key="none" />
          ) : (
            rows.map(({ device, leaving }) => (
              <CollapsingItem key={device.key} itemKey={device.key} collapsed={leaving} onCollapsed={() => drop(device.key)}>
                <DeviceRow
                  device={device}
                  signingOut={device.signingOut}
                  offline={offline}
                  now={now}
                  onSignOut={onSignOut}
                />
              </CollapsingItem>
            ))
          )}
        </Card>
      </Section>
    </Group>
  );
}

/** The loading look of the block: the heading, the count row and two device rows. */
export function DevicesCardSkeleton() {
  const { space } = useTheme();
  return (
    <Group testID="wifi-devices-skeleton">
      <Section title="Devices">
        <Card>
          <View style={{ paddingVertical: space.md, paddingHorizontal: space.lg, minHeight: 64, justifyContent: 'center' }}>
            <Skeleton width={120} height={16} />
          </View>
          <SkeletonRow count={2} />
        </Card>
      </Section>
    </Group>
  );
}
