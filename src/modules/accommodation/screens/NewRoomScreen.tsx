import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  Field,
  ForbiddenState,
  Group,
  NavBar,
  Screen,
  Segmented,
  Stepper,
  Text,
  TextArea,
  useTheme,
} from '@/ui';

import { defaultCapacity, rangePreview } from '../format';
import { useOverview, useWrites } from '../hooks';
import { leave } from '../navigation';
import {
  CAPACITY_MAX,
  CAPACITY_MIN,
  DEFAULT_BLOCKS,
  DEFAULT_CAPACITIES,
  NOTES_MAX,
  RANGE_MAX,
  ROOM_NUMBER_MAX,
  newRoomFormSchema,
  type NewRoomFormValues,
} from '../schemas';

export interface NewRoomScreenProps {
  /** The block the form opens on (the route's `block` parameter). */
  initialBlock?: string;
}

const FIELDS = ['block', 'capacity', 'room_number', 'bulk_from', 'bulk_to', 'notes'] as const;

/**
 * New room (ACC-03): one room with its number, or a range ("from" and "to") for a block, with the beds of each (the block's usual
 * share to start with) and a note. The server makes the rooms and answers with how many it made and how many already existed:
 * that sentence is shown, and the new rooms join the list the overview already has.
 */
export function NewRoomScreen({ initialBlock }: NewRoomScreenProps) {
  const access = useCan('accommodation.access');
  const online = useIsOnline();
  const { space } = useTheme();
  const query = useOverview(access);
  const writes = useWrites();
  const overview = query.data;
  const blocks = overview?.blocks ?? [...DEFAULT_BLOCKS];
  const startBlock = initialBlock !== undefined && blocks.includes(initialBlock) ? initialBlock : blocks[0];
  const touchedBeds = useRef(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const { control, handleSubmit, setError, setValue, clearErrors } = useForm<NewRoomFormValues>({
    resolver: zodResolver(newRoomFormSchema),
    defaultValues: {
      block: startBlock,
      mode: 'single',
      room_number: '',
      bulk_from: '',
      bulk_to: '',
      capacity: defaultCapacity(overview, startBlock, DEFAULT_CAPACITIES),
      notes: '',
    },
  });
  const [block, mode, from, to] = useWatch({ control, name: ['block', 'mode', 'bulk_from', 'bulk_to'] });
  const range = mode === 'range';
  const preview = range ? rangePreview(block, from, to) : null;

  const submit = handleSubmit(async (values) => {
    setRefusal(null);
    const result = await writes.create(values);
    if (result.ok) {
      leave();
      return;
    }
    // The server's own words: under the field it names when it names one, and always in the banner (the toast has gone by then).
    const error = result.error;
    if (isApiError(error)) {
      let placed = false;
      for (const field of FIELDS) {
        const message = error.fieldError(field);
        if (message) {
          setError(field, { type: 'server', message });
          placed = true;
        }
      }
      if (!placed) setRefusal(error.message);
    }
  });

  // No capability, or a server that refuses the person (a capability list that is out of date): nothing here may be used.
  if (!access || (isApiError(query.error) && query.error.isForbidden())) {
    return (
      <Screen testID="accommodation-new-screen" navBar={<NavBar title="New room" leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}>
        <Group>
          <ForbiddenState testID="accommodation-forbidden" action={{ label: 'Go back', onPress: leave }} />
        </Group>
      </Screen>
    );
  }

  const busy = writes.busy !== null;

  return (
    <Screen
      testID="accommodation-new-screen"
      navBar={<NavBar testID="accommodation-new-nav" title="New room" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}
    >
      <Group style={{ gap: space.lg }}>
        {!online ? <Banner testID="accommodation-new-offline" tone="warn" icon="cloud-off" title="Offline · rooms can't be added" message="Connect to add rooms." /> : null}
        {refusal ? <Banner testID="accommodation-new-refused" tone="danger" icon="alert" title={refusal} /> : null}

        <Controller
          control={control}
          name="block"
          render={({ field }) => (
            <View style={{ gap: space.sm }}>
              <Text role="subhead" tone="muted">
                Block
              </Text>
              <Segmented
                testID="accommodation-new-block"
                accessibilityLabel="Block"
                options={blocks.slice(0, 5).map((name) => ({ value: name, label: `Block ${name}` }))}
                value={field.value}
                onChange={(next) => {
                  field.onChange(next);
                  clearErrors();
                  // A block has its usual share (A 3, B 4, C 2) until the person chooses one themselves.
                  if (!touchedBeds.current) setValue('capacity', defaultCapacity(overview, next, DEFAULT_CAPACITIES));
                }}
              />
            </View>
          )}
        />

        <Controller
          control={control}
          name="mode"
          render={({ field }) => (
            <Segmented
              testID="accommodation-new-mode"
              accessibilityLabel="How many rooms"
              options={[
                { value: 'single', label: 'One room' },
                { value: 'range', label: 'A range' },
              ]}
              value={field.value}
              onChange={(next) => {
                field.onChange(next);
                clearErrors();
              }}
            />
          )}
        />

        {range ? (
          <View style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Controller
                  control={control}
                  name="bulk_from"
                  render={({ field, fieldState }) => (
                    <Field
                      ref={field.ref}
                      testID="accommodation-new-from"
                      label="From number"
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      error={fieldState.error?.message}
                      keyboardType="number-pad"
                      maxLength={3}
                      hint={`1 to ${RANGE_MAX}`}
                    />
                  )}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Controller
                  control={control}
                  name="bulk_to"
                  render={({ field, fieldState }) => (
                    <Field
                      ref={field.ref}
                      testID="accommodation-new-to"
                      label="To number"
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      error={fieldState.error?.message}
                      keyboardType="number-pad"
                      maxLength={3}
                      hint={`1 to ${RANGE_MAX}`}
                    />
                  )}
                />
              </View>
            </View>
            <Text role="caption" tone="muted" testID="accommodation-new-preview" accessibilityLiveRegion="polite">
              {preview ? `Makes ${preview}. Numbers that exist already are skipped.` : 'Rooms are numbered with the block, like A-01. Numbers that exist already are skipped.'}
            </Text>
          </View>
        ) : (
          <Controller
            control={control}
            name="room_number"
            render={({ field, fieldState }) => (
              <Field
                ref={field.ref}
                testID="accommodation-new-number"
                label="Room number"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                maxLength={ROOM_NUMBER_MAX}
                autoCapitalize="characters"
                autoCorrect={false}
                hint="For example A-01"
              />
            )}
          />
        )}

        <Controller
          control={control}
          name="capacity"
          render={({ field, fieldState }) => (
            <View style={{ gap: space.xs }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <Text role="body">{range ? 'Beds in each room' : 'Beds in the room'}</Text>
                  <Text role="caption" tone="muted">
                    How many people share.
                  </Text>
                </View>
                <Stepper
                  testID="accommodation-new-capacity"
                  label="Beds"
                  value={field.value}
                  min={CAPACITY_MIN}
                  max={CAPACITY_MAX}
                  onChange={(next) => {
                    touchedBeds.current = true;
                    field.onChange(next);
                  }}
                />
              </View>
              {fieldState.error ? (
                <Text role="caption" tone="danger">
                  {fieldState.error.message}
                </Text>
              ) : null}
            </View>
          )}
        />

        <Controller
          control={control}
          name="notes"
          render={({ field, fieldState }) => (
            <TextArea
              ref={field.ref}
              testID="accommodation-new-notes"
              label="Notes (optional)"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              maxLength={NOTES_MAX}
              minHeight={80}
            />
          )}
        />

        <Button
          testID="accommodation-new-save"
          label={range ? 'Add rooms' : 'Add room'}
          block
          loading={writes.busy === 'create'}
          loadingLabel="Adding..."
          disabled={!online || busy}
          onPress={() => void submit()}
        />
      </Group>
    </Screen>
  );
}
