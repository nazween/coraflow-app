/**
 * The cleaning checklist (parity row FSMS-15): the areas on each outlet's daily cleaning checklist (the paper form FSMS_REC_18).
 * An FSMS admin adds an area, keeps it on the checklist or takes it off with its tick, and puts the areas of an outlet in the
 * order they are cleaned with Up and Down (buttons, not a drag: a drag cannot be done with a screen reader). The ticks and the
 * new order are saved together behind one explicit Save: one save for each area that changed, each the whole item the website
 * sends. An area that was added is saved by its own Save in the sheet.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Card, CheckRow, EmptyState, Field, GlassButton, Group, Section, Text, useTheme } from '@/ui';

import { SettingsPageFrame, SettingsForbidden } from '../components/AdminFrame';
import { ChipPicker } from '../components/FieldRows';
import { FormSheet } from '../components/FormSheet';
import { SaveBar } from '../components/SaveBar';
import { AddRow, type SheetOpener } from '../components/SheetOpeners';
import { frequencyLabel } from '../format';
import { useSendSave, useSettingsPage } from '../hooks';
import { checklistBodies, mergeLoaded, moveItem, newAreaBody, replaceOutletRows, type SettingsSaveBody } from '../payloads';
import { areaFormSchema, type AreaFormValues, type CheckItem, type SettingsOutlet } from '../schemas';

const TEST_ID = 'fsms-checklist';
const SHEET = 'fsms-area-sheet';

/** `outletId` is the outlet the Add row was pressed on; `opener` that row, for the focus to go back to it. */
export interface Adding {
  outletId: number | null;
  opener: SheetOpener;
}

/** One area: its tick keeps it on the checklist, and Up and Down move it among the areas of its outlet. */
function AreaRow({ item, first, last, disabled, onToggle, onMove }: { item: CheckItem; first: boolean; last: boolean; disabled: boolean; onToggle: (id: number, active: boolean) => void; onMove: (id: number, direction: -1 | 1) => void }) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: space.sm }} testID={`${TEST_ID}-area-${item.id}`}>
      <CheckRow
        style={{ flex: 1 }}
        testID={`${TEST_ID}-area-${item.id}-tick`}
        label={item.name}
        description={[frequencyLabel(item.frequency), item.is_active ? '' : 'Switched off'].filter((part) => part !== '').join(' · ')}
        value={item.is_active}
        disabled={disabled}
        onChange={(active) => onToggle(item.id, active)}
      />
      <View style={{ flexDirection: 'row', gap: space.xs }}>
        <GlassButton
          testID={`${TEST_ID}-area-${item.id}-up`}
          label="Up"
          accessibilityLabel={`Move ${item.name} up`}
          disabled={disabled || first}
          onPress={() => onMove(item.id, -1)}
        />
        <GlassButton
          testID={`${TEST_ID}-area-${item.id}-down`}
          label="Down"
          accessibilityLabel={`Move ${item.name} down`}
          disabled={disabled || last}
          onPress={() => onMove(item.id, 1)}
        />
      </View>
    </View>
  );
}

/** The form of the sheet: the outlet the area belongs to, its name and how often it is cleaned. Its own Save adds the area. */
function AreaForm({ outletId, outlets, onClose }: { outletId: number | null; outlets: readonly SettingsOutlet[]; onClose: () => void }) {
  const { send, sending, error } = useSendSave();
  const form = useForm<AreaFormValues>({
    resolver: zodResolver(areaFormSchema),
    mode: 'onChange',
    defaultValues: { outlet_id: outletId ?? 0, name: '', frequency: 'D' },
  });
  const { control, handleSubmit, formState } = form;

  const submit = handleSubmit(async (values) => {
    const body: SettingsSaveBody = { section: 'check_item', item: newAreaBody(values) };
    // The server answers with the whole settings, which hold the new area with the id it was given.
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
            options={outlets.map((outlet) => ({ value: String(outlet.id), label: outlet.name }))}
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
            label="Area or item to clean"
            placeholder="For example Prep tables"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={160}
          />
        )}
      />
      <Controller
        control={control}
        name="frequency"
        render={({ field }) => (
          <ChipPicker
            testID={`${SHEET}-frequency`}
            label="How often"
            hint="A weekly or monthly area stays on the checklist until it is done that week or month."
            options={[
              { value: 'D', label: 'Daily' },
              { value: 'W', label: 'Weekly' },
              { value: 'M', label: 'Monthly' },
            ]}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
      <SaveBar label="Add area" onPress={() => void submit()} onCancel={onClose} busy={sending} invalid={formState.isDirty && !formState.isValid} nothingToSave={!formState.isDirty && !formState.isValid} error={error} testID={`${SHEET}-save`} />
    </>
  );
}

/**
 * The areas as the admin is changing them: a copy of the loaded list, in the order the screen shows it. When the server's list
 * changes and nothing is being changed here, the copy is the server's again; while something is, an area added meanwhile is
 * still taken in (and one the server no longer lists is dropped). Each outlet edits only its own areas: the others stay as they
 * are, so the areas of several outlets can be changed and saved by one Save.
 */
function ChecklistDraft({ loaded, outlets, onAdd }: { loaded: readonly CheckItem[]; outlets: readonly SettingsOutlet[]; onAdd: (adding: Adding) => void }) {
  const { sendAll, sending, error } = useSendSave();
  const [items, setItems] = useState<CheckItem[]>(() => [...loaded]);
  const changing = useRef(false);

  useEffect(() => {
    setItems((current) => {
      if (!changing.current) return [...loaded];
      return mergeLoaded(current, loaded);
    });
  }, [loaded]);

  const bodies = checklistBodies(loaded, items);
  const edit = (outletId: number, next: CheckItem[]) => {
    changing.current = true;
    setItems((current) => replaceOutletRows(current, outletId, next));
  };
  const save = async () => {
    if (await sendAll(bodies)) changing.current = false;
  };

  return (
    <>
      {outlets.length === 0 ? (
        <Group>
          <EmptyState testID={`${TEST_ID}-empty`} icon="building" tone="fill" title="No outlet yet" message="Add an outlet under Outlets first." />
        </Group>
      ) : (
        outlets.map((outlet) => (
          <OutletAreas
            key={outlet.id}
            outlet={outlet}
            items={items.filter((item) => item.outlet_id === outlet.id)}
            sending={sending}
            onEdit={edit}
            onAdd={onAdd}
          />
        ))
      )}
      <Group>
        <Text role="caption" tone="muted">
          Tick an area to keep it on the checklist. Up and Down put the areas in the order they are cleaned.
        </Text>
      </Group>
      <Group>
        <SaveBar label="Save checklist" onPress={() => void save()} busy={sending} nothingToSave={bodies.length === 0} error={error} testID={`${TEST_ID}-save`} />
      </Group>
    </>
  );
}

/**
 * The areas of one outlet, in the order they are cleaned, and under them the row that adds an area. The row keeps a ref to itself:
 * the sheet it opens gives screen reader focus back to it.
 */
function OutletAreas({
  outlet,
  items,
  sending,
  onEdit,
  onAdd,
}: {
  outlet: SettingsOutlet;
  /** The areas of this outlet as the screen shows them now. */
  items: readonly CheckItem[];
  sending: boolean;
  /** The new list of this outlet's areas (only this outlet's: the others are left as they are). */
  onEdit: (outletId: number, next: CheckItem[]) => void;
  onAdd: (adding: Adding) => void;
}) {
  const opener = useRef<View>(null);
  return (
    <Group>
      <Section variant="small" title={outlet.name} aside={items.length ? undefined : 'No areas yet'} testID={`${TEST_ID}-outlet-${outlet.id}`}>
        <Card>
          {items.map((item, index) => (
            <AreaRow
              key={item.id}
              item={item}
              first={index === 0}
              last={index === items.length - 1}
              disabled={sending}
              onToggle={(id, active) => onEdit(outlet.id, items.map((entry) => (entry.id === id ? { ...entry, is_active: active } : entry)))}
              onMove={(id, direction) => onEdit(outlet.id, moveItem(items, id, direction))}
            />
          ))}
          <AddRow label="Add area" opener={opener} disabled={sending} onPress={() => onAdd({ outletId: outlet.id, opener })} />
        </Card>
      </Section>
    </Group>
  );
}

export function ChecklistScreen() {
  const page = useSettingsPage();
  const [adding, setAdding] = useState<Adding | null>(null);

  if (!page.admin) return <SettingsForbidden title="Cleaning checklist" testID={TEST_ID} />;
  const settings = page.settings;

  return (
    <>
      <SettingsPageFrame
        title="Cleaning checklist"
        testID={TEST_ID}
        forbidden={page.forbidden}
        query={page.query}
        lead="The areas on each outlet's cleaning checklist. Weekly and monthly areas stay on it until they are done that week or month."
      >
        {(loaded) => <ChecklistDraft loaded={loaded.check_items} outlets={loaded.outlets} onAdd={setAdding} />}
      </SettingsPageFrame>
      {settings ? (
        <FormSheet visible={adding !== null} title="Add a cleaning area" subtitle="It joins the checklist of its outlet." onClose={() => setAdding(null)} opener={adding?.opener}>
          {adding ? <AreaForm key={adding.outletId ?? 'none'} outletId={adding.outletId} outlets={settings.outlets} onClose={() => setAdding(null)} /> : null}
        </FormSheet>
      ) : null}
    </>
  );
}
