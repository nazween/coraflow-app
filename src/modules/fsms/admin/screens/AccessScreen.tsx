/**
 * Access (parity rows FSMS-16 and FSMS-17): who has food safety access, and what each person does: their role, the outlets they
 * work in, the forms they fill in, and whether they verify. Needs `fsms.admin`.
 *
 * Who can open food safety is decided in the portal, not here: the server refuses a person who does not have access yet, with its
 * own sentence, and the sheet shows that sentence where Save was pressed. So Save stays within reach for everybody, and the
 * sentence the admin reads is the server's (the website greys the button out instead).
 *
 * "Find a person" looks people up in the staff directory with the search every picker of the app uses, and opens the sheet of the
 * person found. Nobody is added here, on the website or in the app: `access_save` takes only a person who already has food safety
 * access in the portal, and the list already holds everybody who does. That search is the events module's, behind `event.create`,
 * so only a holder of it sees "Find a person"; the list's own search field finds anybody on the list.
 */
import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { StaffPicker } from '@/features/opskit';

import { useCan } from '@/lib/modules';
import {
  Avatar,
  Banner,
  Button,
  Card,
  EmptyState,
  Group,
  Pill,
  PressableScale,
  SearchField,
  Section,
  Segmented,
  SkeletonRow,
  Text,
  useTheme,
  type SegmentOption,
} from '@/ui';

import { useFsmsBootstrap } from '../../board/hooks';
import { staffSearch } from '../api';
import { AdminForbidden, AdminFrame, AdminLoad, loadingRows } from '../components/AdminFrame';
import { SwitchRow } from '../components/FieldRows';
import { FormSheet } from '../components/FormSheet';
import { CheckList } from '../components/CheckList';
import { SaveBar } from '../components/SaveBar';
import { AddRow } from '../components/SheetOpeners';
import { formsByGroup } from '../format';
import { ADMIN_ONLY_TITLE, SETTINGS_ROUTE, saveSentence, useAccessQuery, useAccessSave, useSettingsPage } from '../hooks';
import { accessBody, accessDraftOf, accessSummary, matches, pickedPerson, type AccessDraft, type SheetPerson } from '../payloads';
import type { FormDef } from '../../schemas';
import { type AccessPerson, type SettingsOutlet } from '../schemas';

const TEST_ID = 'fsms-access';
const SHEET = 'fsms-person-sheet';

export const ACCESS_LEAD =
  'Who can open Food Safety is set in the portal, under Permissions: Food Safety Access. Portal admins always can. Here you choose each person’s role, the outlets they work in, the forms they fill in, and whether they verify.';

const ROLE_OPTIONS: readonly SegmentOption[] = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Admin' },
];

type Opener = React.RefObject<View | null> | null;

/** The sheet that is open, and what opened it. */
interface Editing {
  person: SheetPerson;
  opener: Opener;
}

/** One person of the list: who they are and the one line that says what they do. Pressed, it opens their sheet. */
function PersonRow({ person, outlets, onOpen }: { person: AccessPerson; outlets: readonly SettingsOutlet[]; onOpen: (person: AccessPerson, opener: Opener) => void }) {
  const { space } = useTheme();
  const opener = useRef<View>(null);
  const facts = [person.position, person.department, person.employee_no].filter((part) => part !== null && part !== '').join(' · ');
  const summary = accessSummary(person, outlets);
  return (
    <PressableScale
      ref={opener}
      testID={`fsms-person-${person.id}`}
      accessibilityRole="button"
      accessibilityLabel={[person.name, facts, summary].filter((part) => part !== '').join('. ')}
      accessibilityHint="Opens what this person does"
      onPress={() => onOpen(person, opener)}
      scaleTo={0.99}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, minHeight: 72 }}
    >
      <Avatar name={person.name} />
      <View style={{ flex: 1, gap: space.xs }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <Text role="callout" tone="lagoon">
            {person.name}
          </Text>
          {person.portal_admin ? <Pill label="Portal admin" icon="shield" tone="sky" /> : null}
          {person.status && person.status !== 'Active' ? <Pill label={person.status} icon="circle-dash" tone="grey" /> : null}
          {!person.has_access ? <Pill label="No portal access" icon="x-circle" tone="coral" /> : null}
        </View>
        {facts ? (
          <Text role="caption" tone="muted">
            {facts}
          </Text>
        ) : null}
        <Text role="subhead" tone="text" testID={`fsms-person-${person.id}-summary`}>
          {summary}
        </Text>
      </View>
    </PressableScale>
  );
}

/** What one person does, with the explicit Save. */
function PersonForm({
  person,
  outlets,
  formDefs,
  formsPending,
  outletsLoading,
  onSave,
  onClose,
}: {
  person: SheetPerson;
  outlets: readonly SettingsOutlet[];
  /** Every form the server defines. Null until the definitions are on the phone: `formsPending` stands where they go. */
  formDefs: Record<string, FormDef> | null;
  /** What stands where the forms go while their definitions are missing: the loading rows, or the error with Try again. */
  formsPending: React.ReactNode;
  /** The outlets are not on the phone yet. */
  outletsLoading: boolean;
  /** Sends the save and resolves true when the server took it; it throws the refusal. */
  onSave: (draft: AccessDraft) => Promise<boolean>;
  onClose: () => void;
}) {
  const { space } = useTheme();
  const [draft, setDraft] = useState<AccessDraft>(() => accessDraftOf(person));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only a portal admin's role is fixed (the website greys out the role of a portal admin only): an FSMS admin who is not a
  // portal admin can be made a user again.
  const fixedRole = person.portal_admin;
  // Every form, the equipment forms too: the server takes any of them for a person, as the website's sheet lists them.
  const groups = useMemo(() => (formDefs === null ? [] : formsByGroup(formDefs)), [formDefs]);
  const everyForm = useMemo((): string[] => (formDefs === null ? [] : Object.values(formDefs).map((form) => form.type)), [formDefs]);
  // Someone who is staff but not a portal user has no `users.id` to save: there is nothing to send.
  const canSave = person.id !== null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (await onSave(draft)) onClose();
    } catch (caught) {
      setError(saveSentence(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Segmented
        testID={`${SHEET}-role`}
        accessibilityLabel="Role"
        options={ROLE_OPTIONS}
        value={draft.role}
        disabled={fixedRole}
        onChange={(value) => setDraft((current) => ({ ...current, role: value === 'admin' ? 'admin' : 'user' }))}
      />
      <Text role="caption" tone="muted">
        {fixedRole
          ? 'A portal admin is an FSMS admin whatever is chosen here.'
          : draft.role === 'admin'
            ? 'An FSMS admin can do everything, including these settings.'
            : 'A user fills in the chosen forms in the chosen outlets.'}
      </Text>
      <SwitchRow
        testID={`${SHEET}-verify`}
        label="Can verify records and see reports"
        value={draft.verify}
        onChange={(verify) => setDraft((current) => ({ ...current, verify }))}
      />
      {draft.role === 'user' ? (
        <>
          <Section variant="small" title="Outlets" aside="None ticked means every outlet" />
          {outletsLoading ? (
            <SkeletonRow testID={`${SHEET}-outlets-loading`} count={2} lines={1} card />
          ) : (
            <CheckList
              testID={`${SHEET}-outlets`}
              options={outlets.map((outlet) => ({ value: String(outlet.id), label: outlet.name }))}
              value={draft.outlets.map(String)}
              onChange={(next) => setDraft((current) => ({ ...current, outlets: next.map(Number) }))}
            />
          )}
          <Section variant="small" title="Forms this person fills in" aside={formDefs === null ? undefined : `${draft.forms.length} of ${everyForm.length} ticked`} />
          {formDefs === null ? (
            formsPending
          ) : (
            groups.map((group) => (
              <CheckList
                key={group.group}
                testID={`${SHEET}-forms`}
                options={group.forms.map((form) => ({ value: form.type, label: form.label, description: form.ref }))}
                value={draft.forms}
                onChange={(forms) => setDraft((current) => ({ ...current, forms }))}
              />
            ))
          )}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {/* Tick all waits for the definitions: it ticks every form the server defines. */}
            <Button testID={`${SHEET}-tick-all`} label="Tick all" variant="tinted" size="sm" disabled={formDefs === null} onPress={() => setDraft((current) => ({ ...current, forms: [...everyForm] }))} />
            <Button testID={`${SHEET}-clear`} label="Clear" variant="tinted" size="sm" onPress={() => setDraft((current) => ({ ...current, forms: [] }))} />
          </View>
        </>
      ) : null}
      {!canSave ? <Banner tone="warn" icon="info" title="This person has no portal account, so there is nothing to set up here." /> : null}
      <SaveBar label="Save access" onPress={() => void save()} onCancel={onClose} busy={busy} nothingToSave={!canSave} error={error} testID={`${SHEET}-save`} />
    </>
  );
}

export interface AccessScreenProps {
  /** The person the route names (`?person=`): their sheet opens when the list is on the phone. */
  person?: number | null;
}

export function AccessScreen({ person: routePerson = null }: AccessScreenProps = {}) {
  const admin = useCan('fsms.admin');
  // The staff search behind "Find a person" is the events module's: without its capability the control is not there at all.
  const canSearch = useCan('event.create');
  const access = useAccessQuery(admin);
  const page = useSettingsPage();
  const saver = useAccessSave();
  const bootstrap = useFsmsBootstrap();
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(false);
  // A sheet is opened by a press or by the picker, or it is the one a link names: `?person=` opens that person's sheet once
  // the list has them, until it is closed.
  const [chosen, setChosen] = useState<Editing | null>(null);
  const [routeDismissed, setRouteDismissed] = useState(false);
  const findOpener = useRef<View>(null);
  const { space } = useTheme();

  const fromRoute =
    routePerson !== null && !routeDismissed ? (access.data?.data.find((candidate) => candidate.id === routePerson) ?? null) : null;
  const editing = chosen ?? (fromRoute ? { person: fromRoute, opener: null } : null);
  const closeSheet = () => {
    setChosen(null);
    setRouteDismissed(true);
  };

  if (!admin || saver.forbidden) {
    return <AdminForbidden title="Access" sentence={ADMIN_ONLY_TITLE} testID={TEST_ID} fallback={SETTINGS_ROUTE} />;
  }

  const people = access.data?.data ?? null;
  const shown = people === null ? [] : people.filter((candidate) => matches(candidate, query));
  const outlets = page.settings?.outlets ?? [];
  const outletsLoading = page.settings === null && !page.query.isError;
  // The forms of the sheet come from the bootstrap: loading rows while it is on its way, and Try again when it failed, in the
  // place the forms go.
  const formDefs = bootstrap.data?.data?.forms ?? null;
  const formsPending = (
    <AdminLoad
      testID={`${SHEET}-forms`}
      grouped={false}
      error={bootstrap.error}
      pending={formDefs === null}
      paused={bootstrap.fetchStatus === 'paused'}
      errorTitle="Couldn't load the forms"
      onRetry={() => void bootstrap.refetch()}
      retrying={bootstrap.isRefetching}
      skeleton={<SkeletonRow testID={`${SHEET}-forms-loading`} count={3} lines={2} card />}
    >
      {null}
    </AdminLoad>
  );
  const editingPerson = editing?.person ?? null;

  return (
    <>
      <AdminFrame
        title="Access"
        testID={TEST_ID}
        largeTitle={false}
        fallback={SETTINGS_ROUTE}
        onRefresh={() => access.refetch()}
        refreshing={access.isRefetching}
      >
        <AdminLoad
          testID={`${TEST_ID}-load`}
          error={access.error}
          pending={people === null}
          paused={access.fetchStatus === 'paused'}
          errorTitle="Couldn't load the people"
          onRetry={() => void access.refetch()}
          retrying={access.isRefetching}
          skeleton={loadingRows(`${TEST_ID}-load`, 4)}
        >
          {people ? (
            <>
              <Group>
                <Text role="body" tone="muted" testID={`${TEST_ID}-lead`} style={{ marginHorizontal: space.xs }}>
                  {ACCESS_LEAD}
                </Text>
              </Group>
              <Group>
                <SearchField testID={`${TEST_ID}-search`} placeholder="Search by name, department or number" value={query} onChange={setQuery} />
              </Group>
              {people.length === 0 ? (
                <Group>
                  <EmptyState
                    testID={`${TEST_ID}-empty`}
                    icon="people"
                    tone="fill"
                    title="Nobody yet"
                    message="Switch on Food Safety Access for people in the portal's Permissions tab, then set them up here."
                  />
                </Group>
              ) : shown.length === 0 ? (
                <Group>
                  <EmptyState
                    testID={`${TEST_ID}-no-match`}
                    icon="search"
                    tone="fill"
                    title={`Nobody matches "${query.trim()}"`}
                    message="Try a name, a department or a staff number."
                  />
                </Group>
              ) : (
                <Group>
                  <Card testID={`${TEST_ID}-people`}>
                    {shown.map((candidate) => (
                      <PersonRow key={candidate.id} person={candidate} outlets={outlets} onOpen={(target, opener) => setChosen({ person: target, opener })} />
                    ))}
                  </Card>
                </Group>
              )}
              {canSearch ? (
                <Group>
                  <Card>
                    <AddRow
                      testID={`${TEST_ID}-find`}
                      icon="search"
                      label="Find a person"
                      opener={findOpener}
                      onPress={() => setPicking(true)}
                    />
                  </Card>
                </Group>
              ) : null}
            </>
          ) : null}
        </AdminLoad>
      </AdminFrame>
      <FormSheet
        visible={editingPerson !== null}
        title={editingPerson?.name ?? ''}
        subtitle={editingPerson ? [editingPerson.position, editingPerson.department, editingPerson.employee_no].filter((part) => part !== null && part !== '').join(' · ') : undefined}
        onClose={closeSheet}
        opener={editing?.opener}
      >
        {editingPerson ? (
          <PersonForm
            key={editingPerson.id ?? 'picked'}
            person={editingPerson}
            outlets={outlets}
            formDefs={formDefs}
            formsPending={formsPending}
            outletsLoading={outletsLoading}
            onSave={(draft) => saver.save(accessBody(editingPerson.id ?? 0, draft)).then(() => true)}
            onClose={closeSheet}
          />
        ) : null}
      </FormSheet>
      <StaffPicker
        visible={picking}
        onClose={() => setPicking(false)}
        search={staffSearch}
        title="Find a person"
        subtitle="Searches the staff directory by name or staff number."
        opener={findOpener}
        onPick={(found) => {
          // Somebody already on the list opens their own sheet; somebody else starts one, which the server refuses until they
          // have food safety access in the portal.
          const known = people?.find((candidate) => candidate.id === found.id) ?? null;
          setChosen({ person: known ?? pickedPerson(found), opener: findOpener });
        }}
        testID={`${TEST_ID}-picker`}
      />
    </>
  );
}
