/**
 * Outlets (parity rows FSMS-14 and FSMS-15): the kitchens and bars that keep food safety records. An FSMS admin adds one, and changes its
 * name, where it comes in the list and whether it is in use; which forms it keeps is the "Forms per outlet" page. Each save sends
 * the whole outlet item the website sends, so the forms and services of the outlet are saved as they were.
 */
import React, { useRef, useState } from 'react';
import type { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Card, EmptyState, Field, Group, Pill, Row } from '@/ui';

import { useFsmsBootstrap } from '../../board/hooks';
import { AdminForbidden, SettingsPageFrame } from '../components/AdminFrame';
import { SwitchRow } from '../components/FieldRows';
import { FormSheet } from '../components/FormSheet';
import { SaveBar } from '../components/SaveBar';
import { BarAction } from '../components/SheetOpeners';
import { pluralText, servicesText } from '../format';
import { ADMIN_ONLY_TITLE, useSendSave, useSettingsPage } from '../hooks';
import { newOutletItem, outletItem, outletOrder, type SettingsSaveBody } from '../payloads';
import { outletFormSchema, type OutletFormValues, type SettingsOutlet } from '../schemas';

const TEST_ID = 'fsms-outlets';
const SHEET = 'fsms-outlet-sheet';

type Opener = React.RefObject<View | null> | null;

interface Editing {
  /** The outlet being changed, or null to add one. */
  outlet: SettingsOutlet | null;
  opener: Opener;
}

function OutletRow({ outlet, serviceLabels, onOpen }: { outlet: SettingsOutlet; serviceLabels: Record<string, string>; onOpen: (editing: Editing) => void }) {
  const opener = useRef<View>(null);
  return (
    <Row
      ref={opener}
      testID={`fsms-outlet-${outlet.id}`}
      title={outlet.name}
      subtitle={`${pluralText(outlet.forms.length, 'kitchen form')} · ${servicesText(outlet.services, serviceLabels)}`}
      trailing={outlet.is_active ? undefined : <Pill label="Inactive" icon="circle-dash" tone="grey" />}
      onPress={() => onOpen({ outlet, opener })}
    />
  );
}

/** The form of the sheet: a name for a new outlet; the name, the order and the Active switch for one that exists. */
function OutletForm({ outlet, onClose }: { outlet: SettingsOutlet | null; onClose: () => void }) {
  const { send, sending, error } = useSendSave();
  const form = useForm<OutletFormValues>({
    resolver: zodResolver(outletFormSchema),
    mode: 'onChange',
    defaultValues: { name: outlet?.name ?? '', order: outlet ? String(outlet.sort_order) : '' },
  });
  const { control, handleSubmit, formState } = form;
  const [active, setActive] = useState(outlet?.is_active ?? true);

  const submit = handleSubmit(async (values) => {
    // A new outlet is sent as the website sends it (a name, active); its order only when one was typed.
    const order = outletOrder(values);
    const added = order === 0 ? newOutletItem(values.name) : { ...newOutletItem(values.name), sort_order: order };
    const body: SettingsSaveBody =
      outlet === null
        ? { section: 'outlet', item: added }
        : { section: 'outlet', item: outletItem(outlet, { name: values.name, sort_order: order, is_active: active }) };
    if (await send(body)) onClose();
  });

  return (
    <>
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <Field
            testID={`${SHEET}-name`}
            label="Name"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            placeholder="For example Main Kitchen"
            maxLength={120}
          />
        )}
      />
      <Controller
        control={control}
        name="order"
        render={({ field, fieldState }) => (
          <Field
            testID={`${SHEET}-order`}
            label="Order"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            hint="Outlets are listed from the lowest number. Leave empty for 0."
            keyboardType="number-pad"
            maxLength={6}
          />
        )}
      />
      {outlet ? (
        <SwitchRow
          testID={`${SHEET}-active`}
          label="Outlet is active"
          description={active ? 'In use: its records are expected.' : 'No longer in use: nothing is expected of it, and its records stay.'}
          value={active}
          onChange={setActive}
        />
      ) : null}
      <SaveBar
        label={outlet ? 'Save outlet' : 'Add outlet'}
        onPress={() => void submit()}
        onCancel={onClose}
        busy={sending}
        invalid={formState.isDirty && !formState.isValid}
        nothingToSave={(!formState.isDirty && !formState.isValid) || (outlet !== null && !formState.isDirty && active === outlet.is_active)}
        error={error}
        testID={`${SHEET}-save`}
      />
    </>
  );
}

export function OutletsScreen() {
  const page = useSettingsPage();
  const bootstrap = useFsmsBootstrap();
  const serviceLabels = bootstrap.data?.data?.services ?? {};
  const [editing, setEditing] = useState<Editing | null>(null);
  const addOpener = useRef<View>(null);

  if (!page.admin) return <AdminForbidden title="Outlets" sentence={ADMIN_ONLY_TITLE} testID={TEST_ID} />;
  const settings = page.settings;

  return (
    <>
      <SettingsPageFrame
        title="Outlets"
        testID={TEST_ID}
        forbidden={page.forbidden}
        query={page.query}
        lead="Each outlet keeps its own kitchen forms. Equipment forms follow the equipment added under Equipment."
        trailing={
          settings ? (
            <BarAction label="Add outlet" icon="plus" onPress={() => setEditing({ outlet: null, opener: addOpener })} opener={addOpener} testID={`${TEST_ID}-add`} />
          ) : undefined
        }
      >
        {(loaded) =>
          loaded.outlets.length === 0 ? (
            <Group>
              <EmptyState testID={`${TEST_ID}-empty`} icon="building" tone="fill" title="No outlet yet" message="Add the first outlet with the button at the top." />
            </Group>
          ) : (
            <Group>
              <Card testID={`${TEST_ID}-list`}>
                {loaded.outlets.map((outlet) => (
                  <OutletRow key={outlet.id} outlet={outlet} serviceLabels={serviceLabels} onOpen={setEditing} />
                ))}
              </Card>
            </Group>
          )
        }
      </SettingsPageFrame>
      {settings ? (
        <FormSheet
          visible={editing !== null}
          title={editing?.outlet ? `Edit ${editing.outlet.name}` : 'Add outlet'}
          subtitle={editing?.outlet ? 'Its name, where it comes in the list, and whether it is in use.' : 'A kitchen or a bar that keeps food safety records.'}
          onClose={() => setEditing(null)}
          opener={editing?.opener}
        >
          {editing ? <OutletForm key={editing.outlet?.id ?? 'new'} outlet={editing.outlet} onClose={() => setEditing(null)} /> : null}
        </FormSheet>
      ) : null}
    </>
  );
}
