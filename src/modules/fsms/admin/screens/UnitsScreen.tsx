/**
 * Equipment (parity rows FSMS-14 and FSMS-15): the chillers, freezers, dishwashers and other machines, each with its own tile on the board. An
 * FSMS admin adds a piece of equipment and changes its outlet, name, kind, check times and whether it is in use, as the website's
 * Equipment tab does. One save sends the whole item the website sends.
 */
import React, { useRef, useState } from 'react';
import type { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { Card, EmptyState, Field, Group, Pill, Row, Section, SkeletonRow } from '@/ui';

import { useFsmsBootstrap } from '../../board/hooks';
import { AdminLoad, SettingsPageFrame, SettingsForbidden } from '../components/AdminFrame';
import { ChipPicker, SwitchRow } from '../components/FieldRows';
import { FormSheet } from '../components/FormSheet';
import { SaveBar } from '../components/SaveBar';
import { BarAction } from '../components/SheetOpeners';
import { checkTimesText, humanize } from '../format';
import { useSendSave, useSettingsPage } from '../hooks';
import { newUnitItem, unitItem, type SettingsSaveBody } from '../payloads';
import { unitFormSchema, type SettingsOutlet, type SettingsUnit, type UnitFormValues } from '../schemas';

const TEST_ID = 'fsms-units';
const SHEET = 'fsms-unit-sheet';

type Opener = React.RefObject<View | null> | null;

interface Editing {
  /** The equipment being changed, or null to add one. */
  unit: SettingsUnit | null;
  opener: Opener;
}

/** Where a new piece of equipment goes by default: the first outlet in use. */
export function firstActiveOutletId(outlets: readonly { id: number; is_active: boolean }[]): number | null {
  return (outlets.find((outlet) => outlet.is_active) ?? outlets[0])?.id ?? null;
}

function UnitRow({ unit, typeLabels, onOpen }: { unit: SettingsUnit; typeLabels: Record<string, string>; onOpen: (editing: Editing) => void }) {
  const opener = useRef<View>(null);
  return (
    <Row
      ref={opener}
      testID={`${TEST_ID}-${unit.id}`}
      title={unit.name}
      subtitle={[typeLabels[unit.type] ?? humanize(unit.type), checkTimesText(unit.check_times)].join(' · ')}
      trailing={unit.is_active ? undefined : <Pill label="Inactive" icon="circle-dash" tone="grey" />}
      onPress={() => onOpen({ unit, opener })}
    />
  );
}

/** The form of the sheet: where the equipment is, its name, its kind, its check times, and whether it is in use. */
function UnitForm({ unit, outlets, typeLabels, onClose }: { unit: SettingsUnit | null; outlets: readonly SettingsOutlet[]; typeLabels: Record<string, string>; onClose: () => void }) {
  const { send, sending, error } = useSendSave();
  const kinds = Object.entries(typeLabels);
  const form = useForm<UnitFormValues>({
    resolver: zodResolver(unitFormSchema),
    mode: 'onChange',
    defaultValues: unit
      ? { outlet_id: unit.outlet_id, name: unit.name, type: unit.type, display: unit.has_display, times: unit.check_times.join(', '), active: unit.is_active }
      : {
          outlet_id: firstActiveOutletId(outlets) ?? 0,
          name: '',
          // The first kind the server lists starts the form.
          type: kinds[0]?.[0] ?? '',
          display: true,
          times: '',
          active: true,
        },
  });
  const { control, handleSubmit, formState } = form;
  const kind = useWatch({ control, name: 'type' }) ?? '';

  const submit = handleSubmit(async (values) => {
    const body: SettingsSaveBody =
      unit === null
        ? { section: 'unit', item: newUnitItem(values) }
        : {
            section: 'unit',
            item: unitItem(unit, { outlet_id: values.outlet_id, name: values.name, type: values.type, has_display: values.display, times: values.times, is_active: values.active }),
          };
    if (await send(body)) onClose();
  });

  return (
    <>
      <Controller
        control={control}
        name="outlet_id"
        render={({ field, fieldState }) => (
          <ChipPicker
            testID={`${SHEET}-outlet`}
            label="Outlet"
            hint={fieldState.error?.message}
            options={outlets.map((outlet) => ({ value: String(outlet.id), label: outlet.name, disabled: !outlet.is_active }))}
            value={field.value === 0 ? null : String(field.value)}
            onChange={(value) => field.onChange(Number(value))}
          />
        )}
      />
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <Field
            testID={`${SHEET}-name`}
            label="Name"
            placeholder="For example Dairy Chiller 1"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={120}
          />
        )}
      />
      <Controller
        control={control}
        name="type"
        render={({ field, fieldState }) => (
          <ChipPicker
            testID={`${SHEET}-type`}
            label="Kind"
            hint={fieldState.error?.message}
            options={kinds.map(([value, label]) => ({ value, label }))}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
      {kind === 'dishwasher' ? (
        <Controller
          control={control}
          name="display"
          render={({ field }) => (
            <SwitchRow
              testID={`${SHEET}-display`}
              label="Has a display"
              description="Switch off for a dishwasher checked with the DishTemp only."
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      ) : null}
      <Controller
        control={control}
        name="times"
        render={({ field, fieldState }) => (
          <Field
            testID={`${SHEET}-times`}
            label="Check times"
            hint="24-hour times separated by commas, like 06:00, 14:00. Leave empty to use the form's times."
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            autoCorrect={false}
            autoCapitalize="none"
          />
        )}
      />
      <Controller
        control={control}
        name="active"
        render={({ field }) => (
          <SwitchRow testID={`${SHEET}-active`} label="Equipment is active" description="Switched off, it leaves the board; its records stay." value={field.value} onChange={field.onChange} />
        )}
      />
      <SaveBar
        label={unit ? 'Save equipment' : 'Add equipment'}
        onPress={() => void submit()}
        onCancel={onClose}
        busy={sending}
        invalid={formState.isDirty && !formState.isValid}
        nothingToSave={(!formState.isDirty && !formState.isValid) || (unit !== null && !formState.isDirty)}
        error={error}
        testID={`${SHEET}-save`}
      />
    </>
  );
}

export function UnitsScreen() {
  const page = useSettingsPage();
  const bootstrap = useFsmsBootstrap();
  const [editing, setEditing] = useState<Editing | null>(null);
  const addOpener = useRef<View>(null);

  if (!page.admin) return <SettingsForbidden title="Equipment" testID={TEST_ID} />;
  const settings = page.settings;
  const kindsLoaded = bootstrap.data?.data?.unit_types ?? null;
  const typeLabels = kindsLoaded ?? {};

  return (
    <>
      <SettingsPageFrame
        title="Equipment"
        testID={TEST_ID}
        forbidden={page.forbidden}
        query={page.query}
        lead="Each piece of equipment gets its own tile on the board. Check times are optional: leave them empty to use the form's times. Dishwashers: switch off “Has a display” for machines checked with the DishTemp only."
        trailing={
          settings ? (
            <BarAction label="Add equipment" icon="plus" onPress={() => setEditing({ unit: null, opener: addOpener })} opener={addOpener} testID={`${TEST_ID}-add`} />
          ) : undefined
        }
      >
        {(loaded) =>
          loaded.units.length === 0 ? (
            <Group>
              <EmptyState testID={`${TEST_ID}-empty`} icon="shield" tone="fill" title="No equipment yet" message="Add the first piece of equipment with the button at the top." />
            </Group>
          ) : (
            loaded.outlets
              .map((outlet) => ({ outlet, units: loaded.units.filter((unit) => unit.outlet_id === outlet.id) }))
              .filter((entry) => entry.units.length > 0)
              .map((entry) => (
                <Group key={entry.outlet.id}>
                  <Section variant="small" title={entry.outlet.name}>
                    <Card testID={`${TEST_ID}-outlet-${entry.outlet.id}`}>
                      {entry.units.map((unit) => (
                        <UnitRow key={unit.id} unit={unit} typeLabels={typeLabels} onOpen={setEditing} />
                      ))}
                    </Card>
                  </Section>
                </Group>
              ))
          )
        }
      </SettingsPageFrame>
      {settings ? (
        <FormSheet
          visible={editing !== null}
          title={editing?.unit ? `Edit ${editing.unit.name}` : 'Add equipment'}
          subtitle="Where it is, what it is called, its kind, and when it is checked."
          onClose={() => setEditing(null)}
          opener={editing?.opener}
        >
          {editing ? (
            // The kinds of equipment come from the bootstrap: until they are on the phone the form waits for them (loading rows,
            // or Try again when they could not be loaded), so its Save is never grey without a reason.
            <AdminLoad
              testID={`${SHEET}-kinds`}
              grouped={false}
              error={bootstrap.error}
              pending={kindsLoaded === null}
              paused={bootstrap.fetchStatus === 'paused'}
              errorTitle="Couldn't load the kinds of equipment"
              onRetry={() => void bootstrap.refetch()}
              retrying={bootstrap.isRefetching}
              skeleton={<SkeletonRow testID={`${SHEET}-kinds-loading`} count={3} lines={1} card />}
            >
              <UnitForm key={editing.unit?.id ?? 'new'} unit={editing.unit} outlets={settings.outlets} typeLabels={typeLabels} onClose={() => setEditing(null)} />
            </AdminLoad>
          ) : null}
        </FormSheet>
      ) : null}
    </>
  );
}
