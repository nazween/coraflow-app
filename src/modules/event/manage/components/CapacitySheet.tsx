import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, Sheet, Stepper, Text, useTheme, type SheetProps } from '@/ui';

import type { EventItem } from '../../types';
import { PLACES_MAX } from '../schemas';

type OpenerRef = NonNullable<SheetProps['opener']>;

/** The jumps of the quick buttons: an event grows by a table or a bus-load, not one place at a time. */
export const QUICK_STEPS = [5, 10] as const;

export interface CapacitySheetProps {
  visible: boolean;
  onClose: () => void;
  /** The event: its name, how many places it has and how many are taken. */
  event: Pick<EventItem, 'name' | 'max_participants' | 'participants_count'>;
  /** The new number of places (never below the people on the event). Then `onClose` runs. */
  onSave: (places: number) => void;
  /** The control that opened the sheet: screen reader focus goes back to it when it closes. */
  opener?: OpenerRef;
  testID?: string;
}

/** The fewest places the event can have: the people on it, and at least one. */
export function placesFloor(event: Pick<EventItem, 'participants_count'>): number {
  return Math.max(1, event.participants_count);
}

/** "20 places, 12 taken, 8 left". */
export function capacitySummary(places: number, taken: number): string {
  const left = Math.max(0, places - taken);
  return `${places} ${places === 1 ? 'place' : 'places'}, ${taken} taken, ${left} left`;
}

/**
 * "Add places" (EVT-12): a sheet with a stepper for the number of places. It cannot go below the people already on the event (the
 * server refuses that too), and Save waits until the number is different. The two quick buttons add 5 or 10 at once.
 */
export function CapacitySheet({ visible, onClose, event, onSave, opener, testID = 'event-capacity' }: CapacitySheetProps) {
  const { space } = useTheme();
  const floor = placesFloor(event);
  const start = Math.max(floor, event.max_participants);
  const [value, setValue] = useState(start);

  // Opening starts from the event's places as they are now (React's way to reset state when a value changes).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setValue(start);
  }

  const bounded = (places: number) => Math.min(PLACES_MAX, Math.max(floor, places));
  const changed = value !== event.max_participants;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add places"
      subtitle={event.name}
      detents={['fit']}
      opener={opener}
    >
      <View testID={testID} style={{ gap: space.lg }}>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Stepper testID={`${testID}-stepper`} label="place" value={value} min={floor} max={PLACES_MAX} onChange={setValue} />
          <Text role="subhead" tone="muted" accessibilityLiveRegion="polite" testID={`${testID}-summary`}>
            {capacitySummary(value, event.participants_count)}
          </Text>
          <Text role="caption" tone="muted" testID={`${testID}-floor`}>
            {event.participants_count > 0
              ? `Not fewer than the ${event.participants_count} ${event.participants_count === 1 ? 'person' : 'people'} on it.`
              : 'Nobody is on it yet.'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.md }}>
          {QUICK_STEPS.map((step) => (
            <Button
              key={step}
              testID={`${testID}-add-${step}`}
              size="sm"
              variant="secondary"
              label={`Add ${step}`}
              accessibilityLabel={`Add ${step} places`}
              onPress={() => setValue(bounded(value + step))}
            />
          ))}
        </View>
        <Button
          testID={`${testID}-save`}
          label="Save places"
          block
          disabled={!changed}
          onPress={() => {
            onSave(value);
            onClose();
          }}
        />
      </View>
    </Sheet>
  );
}
