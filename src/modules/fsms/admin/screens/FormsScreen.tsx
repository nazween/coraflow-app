/**
 * Forms per outlet (parity row FSMS-15): which kitchen forms each outlet keeps, and which services it runs. Equipment forms are not
 * chosen here: each follows the equipment added under Equipment. One save sends the whole outlet item the website sends, with the
 * name, the order and the active switch as they were loaded.
 */
import React, { useMemo, useState } from 'react';

import { EmptyState, Group, Section, Text } from '@/ui';

import { useFsmsBootstrap } from '../../board/hooks';
import { AdminLoad, SettingsPageFrame, SettingsForbidden, loadingRows } from '../components/AdminFrame';
import { ChipPicker } from '../components/FieldRows';
import { CheckList, type CheckOption } from '../components/CheckList';
import { SaveBar } from '../components/SaveBar';
import { outletFormsByGroup, sameValues } from '../format';
import { useSendSave, useSettingsPage } from '../hooks';
import { outletItem, type SettingsSaveBody } from '../payloads';
import type { FormDef } from '../../schemas';
import type { SettingsOutlet } from '../schemas';

const TEST_ID = 'fsms-forms';

/** A group name as a test id can hold it: "Kitchen daily" becomes "kitchen-daily". */
const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const toOptions = (forms: readonly FormDef[]): CheckOption[] => forms.map((form) => ({ value: form.type, label: form.label, description: form.ref }));

/** The ticks of one outlet. It lives as long as that outlet is the one on screen, so switching outlets starts from the saved values. */
function OutletForms({
  outlet,
  outlets,
  formDefs,
  serviceLabels,
  onSwitch,
}: {
  outlet: SettingsOutlet;
  outlets: readonly SettingsOutlet[];
  formDefs: Record<string, FormDef>;
  serviceLabels: Record<string, string>;
  onSwitch: (outletId: number) => void;
}) {
  const groups = useMemo(() => outletFormsByGroup(formDefs), [formDefs]);
  const serviceOptions = useMemo<CheckOption[]>(() => Object.entries(serviceLabels).map(([value, label]) => ({ value, label })), [serviceLabels]);
  const [forms, setForms] = useState<string[]>(outlet.forms);
  const [services, setServices] = useState<string[]>(outlet.services);
  const { send, sending, error } = useSendSave();

  const submit = async () => {
    const body: SettingsSaveBody = { section: 'outlet', item: outletItem(outlet, { forms, services }) };
    await send(body);
  };
  const unchanged = sameValues(forms, outlet.forms) && sameValues(services, outlet.services);

  return (
    <>
      {outlets.length > 1 ? (
        <Group>
          <ChipPicker
            label="Outlet"
            testID={`${TEST_ID}-outlet`}
            options={outlets.map((candidate) => ({ value: String(candidate.id), label: candidate.name }))}
            value={String(outlet.id)}
            onChange={(value) => onSwitch(Number(value))}
          />
        </Group>
      ) : null}
      <Group>
        <Text role="caption" tone="muted">
          A form switched on for an outlet counts from the day it is switched on.
        </Text>
      </Group>
      <Group>
        <Section variant="small" title="Services">
          <CheckList testID={`${TEST_ID}-services`} options={serviceOptions} value={services} onChange={setServices} disabled={sending} />
        </Section>
      </Group>
      {groups.map((group) => (
        <Group key={group.group}>
          <Section variant="small" title={group.group}>
            <CheckList testID={`${TEST_ID}-${slug(group.group)}`} options={toOptions(group.forms)} value={forms} onChange={setForms} disabled={sending} />
          </Section>
        </Group>
      ))}
      <Group>
        <SaveBar label="Save forms" onPress={() => void submit()} busy={sending} nothingToSave={unchanged} error={error} testID={`${TEST_ID}-save`} />
      </Group>
    </>
  );
}

export interface FormsScreenProps {
  /** The outlet the route names, when it is one of the settings' outlets. */
  outlet?: number | null;
}

export function FormsScreen({ outlet: routeOutlet = null }: FormsScreenProps = {}) {
  const page = useSettingsPage();
  const bootstrap = useFsmsBootstrap();
  const [chosen, setChosen] = useState<number | null>(routeOutlet);

  if (!page.admin) return <SettingsForbidden title="Forms per outlet" testID={TEST_ID} />;
  const defs = bootstrap.data?.data ?? null;

  return (
    <SettingsPageFrame
      title="Forms per outlet"
      testID={TEST_ID}
      forbidden={page.forbidden}
      query={page.query}
      lead="Tick the kitchen forms this outlet keeps and the services it runs. Equipment forms follow the equipment added under Equipment."
    >
      {(settings) => {
        // The forms come from the bootstrap: while it is on its way the rows load, and when it failed they say so, with Try again.
        if (!defs) {
          return (
            <AdminLoad
              testID={`${TEST_ID}-defs`}
              error={bootstrap.error}
              pending
              paused={bootstrap.fetchStatus === 'paused'}
              errorTitle="Couldn't load the forms"
              onRetry={() => void bootstrap.refetch()}
              retrying={bootstrap.isRefetching}
              skeleton={loadingRows(`${TEST_ID}-defs`, 3)}
            >
              {null}
            </AdminLoad>
          );
        }
        const onScreen = settings.outlets.find((candidate) => candidate.id === chosen) ?? settings.outlets[0];
        if (!onScreen) {
          return (
            <Group>
              <EmptyState testID={`${TEST_ID}-empty`} icon="building" tone="fill" title="No outlet yet" message="Add an outlet under Outlets first." />
            </Group>
          );
        }
        return (
          <OutletForms
            key={onScreen.id}
            outlet={onScreen}
            outlets={settings.outlets}
            formDefs={defs.forms}
            serviceLabels={defs.services}
            onSwitch={setChosen}
          />
        );
      }}
    </SettingsPageFrame>
  );
}
