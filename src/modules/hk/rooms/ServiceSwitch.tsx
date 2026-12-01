import React from 'react';
import { View } from 'react-native';

import { Banner, Segmented, useTheme } from '@/ui';

import type { Service, Slot } from '../schemas';

export interface ServiceSwitchProps {
  slot: Slot;
  service: Service;
  onChange: (slot: Slot) => void;
}

const OPTIONS = [
  { value: 'morning', label: 'Morning' },
  { value: 'evening', label: 'Evening' },
] as const;

/**
 * The service switch of My rooms: Morning and Evening. What may be worked is the server's call, by its own clock: a service that is
 * closed (or not open yet) says why, in the server's words ("Morning service closed at 17:00"), and the card actions of that service
 * are off. The reason shows under the switch for the service that is picked.
 */
export function ServiceSwitch({ slot, service, onChange }: ServiceSwitchProps) {
  const { space } = useTheme();
  const state = service.slots[slot];
  const closed = !state.open;

  return (
    <View style={{ gap: space.sm }}>
      <Segmented
        testID="hk-service-switch"
        accessibilityLabel="Service"
        options={OPTIONS}
        value={slot}
        onChange={(value) => onChange(value === 'evening' ? 'evening' : 'morning')}
      />
      {closed ? (
        <Banner testID="hk-service-closed" tone="warn" icon="clock" title={state.reason ?? `The ${slot} service is closed.`} />
      ) : null}
    </View>
  );
}
