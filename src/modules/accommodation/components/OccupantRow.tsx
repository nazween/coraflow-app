import React, { useRef } from 'react';
import { View } from 'react-native';

import { Avatar, LinkButton, Pill, Text, useTheme } from '@/ui';

import type { Occupant } from '../schemas';
import type { ControlRef } from './RoomSheet';

export interface OccupantRowProps {
  occupant: Occupant;
  /** Captains exist in this room (three or more beds, and the room is not exempt). Staff can then be made captain. */
  captainsEnabled: boolean;
  /** Greys the buttons while a write is out, or when the phone has no connection. */
  disabled?: boolean;
  /** `opener` is the button that was pressed: screen reader focus returns to it when the question that follows has closed. */
  onRemove: (occupant: Occupant, opener: ControlRef) => void;
  onMakeCaptain: (occupant: Occupant, opener: ControlRef) => void;
  onRemoveCaptain: (occupant: Occupant, opener: ControlRef) => void;
  testID?: string;
}

/**
 * One person (or external guest) in a room: their picture, name, department, the captain mark and the external mark, and below
 * them the things the manager can do: Make captain or Remove captain (staff only, where the room has captains) and Remove. Every
 * button is at least 44 pt and says whose it is to a screen reader.
 */
export function OccupantRow({
  occupant,
  captainsEnabled,
  disabled = false,
  onRemove,
  onMakeCaptain,
  onRemoveCaptain,
  testID = `accommodation-occupant-${occupant.assignment_id}`,
}: OccupantRowProps) {
  const { space } = useTheme();
  const makeCaptainRef = useRef<View>(null);
  const removeCaptainRef = useRef<View>(null);
  const removeRef = useRef<View>(null);
  const detail = occupant.is_guest ? 'Third-party staff' : [occupant.staff_id, occupant.department].filter((part) => part !== '').join(' · ');
  const canCaptain = captainsEnabled && !occupant.is_guest;

  return (
    <View testID={testID} style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Avatar name={occupant.name} size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text role="body" weight="medium">
            {occupant.name}
          </Text>
          {detail !== '' ? (
            <Text role="caption" tone="muted">
              {detail}
            </Text>
          ) : null}
          {occupant.is_captain || occupant.is_guest ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs }}>
              {occupant.is_captain ? <Pill testID={`${testID}-captain`} icon="key" tone="coral" label="Captain" /> : null}
              {occupant.is_guest ? <Pill testID={`${testID}-external`} icon="people" tone="grey" label="External" /> : null}
            </View>
          ) : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
        {canCaptain && !occupant.is_captain ? (
          <LinkButton
            ref={makeCaptainRef}
            testID={`${testID}-make-captain`}
            label="Make captain"
            size="sm"
            disabled={disabled}
            accessibilityLabel={`Make ${occupant.name} captain`}
            onPress={() => onMakeCaptain(occupant, makeCaptainRef)}
          />
        ) : null}
        {canCaptain && occupant.is_captain ? (
          <LinkButton
            ref={removeCaptainRef}
            testID={`${testID}-remove-captain`}
            label="Remove captain"
            size="sm"
            disabled={disabled}
            accessibilityLabel={`Remove ${occupant.name} as captain`}
            onPress={() => onRemoveCaptain(occupant, removeCaptainRef)}
          />
        ) : null}
        <LinkButton
          ref={removeRef}
          testID={`${testID}-remove`}
          label="Remove"
          size="sm"
          disabled={disabled}
          accessibilityLabel={`Remove ${occupant.name} from the room`}
          onPress={() => onRemove(occupant, removeRef)}
        />
      </View>
    </View>
  );
}
