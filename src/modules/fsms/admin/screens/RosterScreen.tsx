/**
 * The hygiene roster (parity row FSMS-15): the kitchen team members checked each day on the personal hygiene form
 * (FSMS_REC_29). Each one is one expected check a day. An FSMS admin adds a team member and keeps one on the roster or takes
 * them off with their tick, saved behind one explicit Save. These are the kitchen's own team, not portal users: who may use food
 * safety is the Access page.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Card, CheckRow, EmptyState, Field, Group, Section, Text } from '@/ui';

import { SettingsPageFrame, SettingsForbidden } from '../components/AdminFrame';
import { ChipPicker } from '../components/FieldRows';
import { FormSheet } from '../components/FormSheet';
import { SaveBar } from '../components/SaveBar';
import { AddRow, type SheetOpener } from '../components/SheetOpeners';
import { useSendSave, useSettingsPage } from '../hooks';
import { mergeLoaded, newRosterBody, rosterBody, type SettingsSaveBody } from '../payloads';
import { rosterFormSchema, type RosterFormValues, type RosterMember, type SettingsOutlet } from '../schemas';

const TEST_ID = 'fsms-roster';
const SHEET = 'fsms-roster-sheet';

/** `outletId` is the outlet the Add row was pressed on; `opener` that row, for the focus to go back to it. */
export interface Adding {
  outletId: number | null;
  opener: SheetOpener;
}

/** The saves of the team members whose tick changed: each the whole item the website sends to switch one on or off. */
export function rosterBodies(loaded: readonly RosterMember[], draft: readonly RosterMember[]): SettingsSaveBody[] {
  return draft.flatMap((member) => {
    const before = loaded.find((candidate) => candidate.id === member.id);
    return before && before.is_active !== member.is_active ? [{ section: 'staff', item: rosterBody(member) }] : [];
  });
}

/** The form of the sheet: the outlet the team member works in and their name. Its own Save adds them. */
function MemberForm({ outletId, outlets, onClose }: { outletId: number | null; outlets: readonly SettingsOutlet[]; onClose: () => void }) {
  const { send, sending, error } = useSendSave();
  const form = useForm<RosterFormValues>({
    resolver: zodResolver(rosterFormSchema),
    mode: 'onChange',
    defaultValues: { outlet_id: outletId ?? 0, name: '' },
  });
  const { control, handleSubmit, formState } = form;

  const submit = handleSubmit(async (values) => {
    const body: SettingsSaveBody = { section: 'staff', item: newRosterBody(values) };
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
            label="Name"
            placeholder="First name and last name"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={160}
          />
        )}
      />
      <SaveBar label="Add team member" onPress={() => void submit()} onCancel={onClose} busy={sending} invalid={formState.isDirty && !formState.isValid} nothingToSave={!formState.isDirty && !formState.isValid} error={error} testID={`${SHEET}-save`} />
    </>
  );
}

/**
 * The team members as the admin is changing them: a copy of the loaded list, taken over from the server again when nothing is being
 * changed. While something is, a team member added meanwhile is still taken in, and one the server no longer lists is dropped.
 */
function RosterDraft({ loaded, outlets, onAdd }: { loaded: readonly RosterMember[]; outlets: readonly SettingsOutlet[]; onAdd: (adding: Adding) => void }) {
  const { sendAll, sending, error } = useSendSave();
  const [members, setMembers] = useState<RosterMember[]>(() => [...loaded]);
  const changing = useRef(false);

  useEffect(() => {
    setMembers((current) => (changing.current ? mergeLoaded(current, loaded) : [...loaded]));
  }, [loaded]);

  const bodies = rosterBodies(loaded, members);
  const save = async () => {
    if ((await sendAll(bodies)) !== null) changing.current = false;
  };
  const toggle = (id: number, active: boolean) => {
    changing.current = true;
    setMembers((current) => current.map((member) => (member.id === id ? { ...member, is_active: active } : member)));
  };

  return (
    <>
      {outlets.length === 0 ? (
        <Group>
          <EmptyState testID={`${TEST_ID}-empty`} icon="building" tone="fill" title="No outlet yet" message="Add an outlet under Outlets first." />
        </Group>
      ) : (
        outlets.map((outlet) => (
          <OutletMembers
            key={outlet.id}
            outlet={outlet}
            members={members.filter((member) => member.outlet_id === outlet.id)}
            sending={sending}
            onToggle={toggle}
            onAdd={onAdd}
          />
        ))
      )}
      <Group>
        <Text role="caption" tone="muted">
          Tick a team member to keep them on the roster: each one is one expected check a day.
        </Text>
      </Group>
      <Group>
        <SaveBar label="Save roster" onPress={() => void save()} busy={sending} nothingToSave={bodies.length === 0} error={error} testID={`${TEST_ID}-save`} />
      </Group>
    </>
  );
}

/** The team members of one outlet, and under them the row that adds one. The row keeps a ref to itself: the sheet it opens gives focus back to it. */
function OutletMembers({
  outlet,
  members,
  sending,
  onToggle,
  onAdd,
}: {
  outlet: SettingsOutlet;
  members: readonly RosterMember[];
  sending: boolean;
  onToggle: (id: number, active: boolean) => void;
  onAdd: (adding: Adding) => void;
}) {
  const opener = useRef<View>(null);
  return (
    <Group>
      <Section variant="small" title={outlet.name} aside={members.length ? undefined : 'No team members yet'} testID={`${TEST_ID}-outlet-${outlet.id}`}>
        <Card>
          {members.map((member) => (
            <CheckRow
              key={member.id}
              testID={`${TEST_ID}-member-${member.id}`}
              label={member.name}
              description={member.is_active ? '' : 'Switched off'}
              value={member.is_active}
              disabled={sending}
              onChange={(active) => onToggle(member.id, active)}
            />
          ))}
          <AddRow label="Add team member" opener={opener} disabled={sending} onPress={() => onAdd({ outletId: outlet.id, opener })} />
        </Card>
      </Section>
    </Group>
  );
}

export function RosterScreen() {
  const page = useSettingsPage();
  const [adding, setAdding] = useState<Adding | null>(null);

  if (!page.admin) return <SettingsForbidden title="Hygiene roster" testID={TEST_ID} />;
  const settings = page.settings;

  return (
    <>
      <SettingsPageFrame
        title="Hygiene roster"
        testID={TEST_ID}
        forbidden={page.forbidden}
        query={page.query}
        lead="The team members checked each day on the personal hygiene form. They are the kitchen's own team, not portal users."
      >
        {(loaded) => <RosterDraft loaded={loaded.staff} outlets={loaded.outlets} onAdd={setAdding} />}
      </SettingsPageFrame>
      {settings ? (
        <FormSheet
          visible={adding !== null}
          title="Add a team member"
          subtitle="They join the roster of their outlet."
          onClose={() => setAdding(null)}
          opener={adding?.opener}
        >
          {adding ? <MemberForm key={adding.outletId ?? 'none'} outletId={adding.outletId} outlets={settings.outlets} onClose={() => setAdding(null)} /> : null}
        </FormSheet>
      ) : null}
    </>
  );
}
