import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { applyFieldErrors } from '@/features/workflow';
import { TimeField } from '@/features/opskit';
import { formatLong } from '@/features/datetime';
import { formatDateTime, formatTime } from '@/lib/format';
import { useIsOnline } from '@/lib/net';
import type { ApiPage } from '@/lib/query';
import {
  ACTION_BAR_BOTTOM,
  Card,
  ChipGroup,
  EmptyState,
  Field,
  FloatingActionBar,
  Group,
  NavBar,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  TextArea,
  confirm,
  toast,
  useTheme,
} from '@/ui';

import { OUTCOME_CHIPS } from '../../rooms/status';
import type { Slot } from '../../schemas';
import { AdminBoard, BACK, isGone, type NotFoundCopy } from '../components/AdminScreen';
import { ResetSheet } from '../components/ResetSheet';
import { VisitPill, outcomePill } from '../components/StatusPills';
import { failureSentence, isHandledElsewhere, useAdminAllowed, useAdminWrites, useEditor } from '../hooks';
import { editorKey } from '../keys';
import { dashboardRoute, dayOf, leave, open, replace, visitIdOf, visitRoute } from '../navigation';
import {
  VISIT_STATUSES,
  VISIT_STATUS_LABELS,
  formValues,
  visitDiff,
  visitFormSchema,
  type Editor,
  type Quantity,
  type ResetAnswer,
  type ResetTarget,
  type VisitForm,
  type VisitFormValues,
  type VisitSaved,
} from '../schemas';

export interface VisitEditorScreenProps {
  /** The `[id]` of the route: the visit's number. */
  id?: string | number | readonly (string | number)[] | null;
}

const SLOT_LABEL: Record<Slot, string> = { morning: 'Morning', evening: 'Evening' };

/** The floating Save bar is 70 pt of glass 28 pt above the bottom edge; the content leaves that room. */
const ACTION_BAR_HEIGHT = 70;

/** What the screen says when the server answers 404: the visit was reset, or is gone some other way. Trying again cannot bring it back. */
const VISIT_GONE: NotFoundCopy = { title: 'This visit is no longer there', message: 'It may have been reset.', action: { label: 'Go back', onPress: leave } };

/** The inputs of the form. The four outcomes are one input, so a 422 on any of them lands under that one. */
const FIELD_NAMES = ['status', 'pax', 'arr_time', 'in_at', 'out_at', 'outcome', 'comment'] as const satisfies readonly (keyof VisitFormValues)[];
const OUTCOME_FIELDS = { dnd: 'outcome', double_lock: 'outcome', refused: 'outcome', refused_items: 'outcome' } as const;

/** The outcome choices: "None" first, so a wrongly logged outcome can be taken off, then the four outcomes, one at a time. */
const OUTCOME_OPTIONS = [{ value: '', label: 'None' }, ...OUTCOME_CHIPS.map((chip) => ({ value: chip.key, label: chip.label, icon: chip.icon }))];

/** "Bath towel x2, Hand towel x3" */
function quantities(items: readonly Quantity[]): string {
  return items.filter((item) => item.qty > 0).map((item) => `${item.label} x${item.qty}`).join(', ');
}

interface VisitEditorFormProps {
  editor: Editor;
  query: UseQueryResult<Editor, Error>;
}

/**
 * The editor of one visit, mounted once its answer is here: the inputs start from what is stored (status, pax, arrival, entry and exit
 * times, the four outcomes one at a time, the comment) on the very first frame. Save sends only the fields that changed; what the server
 * kept is then shown, not what was typed. Reset service is the destructive row at the bottom: it asks for a reason behind `confirm()`
 * and goes back to the dashboard of the visit's day.
 */
function VisitEditorForm({ editor, query }: VisitEditorFormProps) {
  const { space } = useTheme();
  const allowed = useAdminAllowed();
  const online = useIsOnline();
  const client = useQueryClient();
  const writes = useAdminWrites();
  const visitId = editor.visit?.id ?? 0;
  const roomNo = editor.visit?.room_no ?? '';
  const [resetOpen, setResetOpen] = useState(false);
  const form = useForm<VisitFormValues>({ resolver: zodResolver(visitFormSchema), defaultValues: formValues(editor.form) });
  const { control, formState, handleSubmit, reset } = form;
  const dirty = formState.isDirty;

  // What the inputs started from: the stored form of the answer they were last reset to. Save sends what differs from this, so an input
  // the person never touched is never sent. It moves only where the inputs are reset (below, and after a save), never on its own.
  const baseline = useRef<VisitForm>(editor.form);

  // A later answer (a read after a notice, or the cache after a save): untouched inputs follow it, and what the person typed is kept on
  // top of it. An attendant who presses Room out or writes a comment while the editor is open is then not undone by a Save of Pax.
  useEffect(() => {
    if (baseline.current === editor.form) return;
    const before = formValues(baseline.current);
    const typed = form.getValues();
    const next = formValues(editor.form);
    baseline.current = editor.form;
    reset(next, { keepErrors: true });
    for (const name of FIELD_NAMES) {
      if (typed[name] !== before[name] && typed[name] !== next[name]) form.setValue(name, typed[name], { shouldDirty: true });
    }
  }, [editor.form, form, reset]);

  const requestClose = useCallback(async () => {
    if (!form.formState.isDirty) {
      leave();
      return;
    }
    if (await confirm({ title: 'Discard your changes?', message: 'What you changed will be lost.', confirmLabel: 'Discard', destructive: true })) leave();
  }, [form]);

  // The Android back button asks the same question when there is something to lose.
  useEffect(() => {
    if (!dirty && !writes.busy) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!writes.busy) void requestClose();
      return true;
    });
    return () => subscription.remove();
  }, [dirty, writes.busy, requestClose]);

  const onValid = async (values: VisitFormValues) => {
    const body = visitDiff(values, baseline.current);
    if (Object.keys(body).length === 0) {
      toast({ message: 'Nothing to save.', tone: 'info' });
      return;
    }
    const outcome = await writes.save(visitId, body);
    if (!outcome.ok) {
      if (!outcome.skipped && !isHandledElsewhere(outcome.error)) {
        if (!applyFieldErrors(form, outcome.error, { map: OUTCOME_FIELDS, only: FIELD_NAMES })) toast({ message: failureSentence(outcome.error), tone: 'danger' });
      }
      return;
    }
    const saved: VisitSaved = outcome.value;
    if (saved.visit) {
      client.setQueryData<ApiPage<Editor>>(editorKey(visitId), (old) => (old ? { ...old, data: { ...old.data, visit: saved.visit, form: saved.form } } : old));
    }
    // Show what the server stored, not what was typed, and diff the next Save against it.
    baseline.current = saved.form;
    reset(formValues(saved.form));
    writes.refreshVisits(visitId);
    const exit = saved.visit?.out_at ?? null;
    const afterMidnight = Boolean(saved.visit?.in_at && exit && exit.slice(0, 10) !== saved.visit.in_at.slice(0, 10));
    toast({ message: afterMidnight ? `Visit saved. The exit is after midnight, on ${exit?.slice(0, 10)}.` : 'Visit saved.' });
  };
  // Built at the press, not during render: the save reads the baseline (a ref) only then.
  const submit = () => handleSubmit(onValid)();

  const onReset = (answer: ResetAnswer, target: ResetTarget) => {
    setResetOpen(false);
    // The visit is gone: nothing of it stays on the phone.
    client.removeQueries({ queryKey: editorKey(target.id) });
    toast({ message: `Service reset. Room ${roomNo} can be serviced again.` });
    writes.refreshVisits(target.id);
    replace(dashboardRoute(dayOf(answer.date)));
  };

  const navBar = <NavBar testID="hk-admin-editor-nav" title="Edit visit" leading={{ icon: 'chev-l', label: 'Back', onPress: () => void requestClose() }} />;

  const overlay = (
    <>
      <FloatingActionBar
        testID="hk-admin-editor-bar"
        primary={{ label: 'Save', icon: 'check', onPress: () => void submit(), loading: writes.busy, loadingLabel: 'Saving', disabled: !online || !dirty }}
      />
      {!online ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT, paddingHorizontal: space.gutter }}>
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            Changes to a visit need a connection.
          </Text>
        </View>
      ) : null}
    </>
  );

  return (
    <AdminBoard testID="hk-admin-editor" navBar={navBar} allowed={allowed} query={query} errorTitle="Couldn't load this visit" bottomInset={ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT + space.lg} overlay={overlay}>
      {(data: Editor) => {
        const current = data.visit;
        if (current === null) {
          return (
            <Group>
              <EmptyState testID="hk-admin-editor-missing" icon="alert" tone="sand" title="Couldn't load this visit" message="The visit is not in a shape this app can edit." />
            </Group>
          );
        }
        const otherSlot: Slot = current.service_slot === 'morning' ? 'evening' : 'morning';
        const other = data.slots[otherSlot];
        const activity = current.activity;
        const given = activity
          ? [quantities(activity.handed_over.towels), quantities(activity.handed_over.items), activity.handed_over.beddings ? 'Beddings changed' : ''].filter(Boolean).join(', ')
          : '';
        const times = [current.in_time ? `in ${current.in_time}` : null, current.out_time ? `out ${current.out_time}` : null].filter((part): part is string => part !== null);
        const otherLine = [other?.attendant ?? 'Unknown attendant', other?.in_at ? `in ${formatTime(other.in_at)}` : null, other?.handed_over].filter(Boolean).join(' · ');

        return (
          <View>
            <Group>
              <Card padded testID="hk-admin-editor-facts">
                <Text role="title2" tone="lagoon">
                  {`Room ${current.room_no} · ${SLOT_LABEL[current.service_slot]}`}
                </Text>
                <Text role="caption" tone="muted">
                  {[formatLong(current.visit_date), current.logged_by?.staff_id].filter(Boolean).join(' · ')}
                </Text>
                <Row icon="hk" title="Status" trailing={<VisitPill visit={current} />} />
                <Row icon="people" title={current.attendant ?? 'Unknown attendant'} subtitle={times.length > 0 ? times.join(' · ') : 'Not in yet'} />
                {current.auto_closed_label ? (
                  <Text role="subhead" tone="coralInk">
                    {current.auto_closed_label}
                  </Text>
                ) : null}
                {current.sent_late_label ? (
                  <Text role="subhead" tone="muted">
                    {current.sent_late_label}
                  </Text>
                ) : null}
                {activity ? (
                  <>
                    <Text role="subhead">What the attendant did</Text>
                    <Text role="caption" tone="muted">
                      {`${activity.closed}${given ? ` · Handed over: ${given}` : ''}${activity.duration_label ? ` · ${activity.duration_label}` : ''}`}
                    </Text>
                    {activity.last_changed_by ? (
                      <Text role="caption" tone="muted">
                        {`Changed last by ${activity.last_changed_by.name}${activity.last_changed_at ? ` at ${formatDateTime(activity.last_changed_at)}` : ''}`}
                      </Text>
                    ) : null}
                  </>
                ) : null}
                {other ? (
                  <Row
                    testID="hk-admin-editor-other"
                    icon="door-in"
                    title={`${SLOT_LABEL[otherSlot]} service of this room`}
                    subtitle={otherLine || undefined}
                    trailing={outcomePill(other.outcome, other.label)}
                    onPress={() => open(visitRoute(other.id))}
                  />
                ) : null}
              </Card>
            </Group>

            <Group>
              <Section title="Edit">
                <Card padded>
                  <Text role="subhead">Room status</Text>
                  <Controller
                    control={control}
                    name="status"
                    render={({ field, fieldState }) => (
                      <>
                        <ChipGroup
                          testID="hk-admin-edit-status"
                          accessibilityLabel="Room status"
                          options={VISIT_STATUSES.map((code) => ({ value: code, label: VISIT_STATUS_LABELS[code] }))}
                          value={field.value || null}
                          onChange={field.onChange}
                        />
                        {fieldState.error?.message ? (
                          <Text role="subhead" tone="danger">
                            {fieldState.error.message}
                          </Text>
                        ) : null}
                      </>
                    )}
                  />
                  <Controller
                    control={control}
                    name="pax"
                    render={({ field, fieldState }) => (
                      <Field testID="hk-admin-edit-pax" label="Pax" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} keyboardType="number-pad" maxLength={5} hint="How many guests are in the room." />
                    )}
                  />
                  <Controller
                    control={control}
                    name="arr_time"
                    render={({ field, fieldState }) => (
                      <TimeField testID="hk-admin-edit-arr_time" label="Arrival time" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} clearable minuteStep={1} />
                    )}
                  />
                  <Controller
                    control={control}
                    name="in_at"
                    render={({ field, fieldState }) => (
                      <TimeField testID="hk-admin-edit-in_at" label="Entry time" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} minuteStep={1} />
                    )}
                  />
                  <Controller
                    control={control}
                    name="out_at"
                    render={({ field, fieldState }) => (
                      <TimeField testID="hk-admin-edit-out_at" label="Exit time" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} clearable minuteStep={1} hint="An exit earlier than the entry counts as after midnight." />
                    )}
                  />
                  <Text role="subhead">Outcome</Text>
                  <Controller
                    control={control}
                    name="outcome"
                    render={({ field, fieldState }) => (
                      <>
                        <ChipGroup
                          testID="hk-admin-edit-outcome"
                          accessibilityLabel="Outcome"
                          options={OUTCOME_OPTIONS}
                          value={field.value}
                          onChange={field.onChange}
                        />
                        {fieldState.error?.message ? (
                          <Text role="subhead" tone="danger">
                            {fieldState.error.message}
                          </Text>
                        ) : null}
                      </>
                    )}
                  />
                  <Controller
                    control={control}
                    name="comment"
                    render={({ field, fieldState }) => (
                      <TextArea testID="hk-admin-edit-comment" label="Comment" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} maxLength={5000} />
                    )}
                  />
                </Card>
              </Section>
            </Group>

            <Group>
              <Card>
                <Row
                  testID="hk-admin-reset"
                  icon="undo"
                  title="Reset service"
                  subtitle={online ? 'Take this service back so it can be done again.' : 'Resetting a service needs a connection.'}
                  destructive
                  disabled={!online || writes.busy}
                  onPress={() => setResetOpen(true)}
                />
              </Card>
            </Group>

            <ResetSheet visible={resetOpen} onClose={() => setResetOpen(false)} targets={data.reset_targets} selectedId={data.reset_selected} note={data.reset_note} roomNo={current.room_no} writes={writes} onReset={onReset} />
          </View>
        );
      }}
    </AdminBoard>
  );
}

/**
 * `/m/hk/admin/visit/[id]` (HK-15, HK-16): the visit editor, `VisitEditorForm` once its answer is here.
 *
 * Both writes are online only (they change an attendant's work and need the latest state): offline they are off, and say why.
 *
 * States: a skeleton with the footprint of the cards; not found (the visit is gone: a 404, also one that comes while the editor is open);
 * a link that names no visit; the error with "Try again"; offline (what was read stays); and forbidden without `hk.admin` or on a 403.
 */
export function VisitEditorScreen({ id }: VisitEditorScreenProps = {}) {
  const allowed = useAdminAllowed();
  const visitId = visitIdOf(Array.isArray(id) ? id[0] : id);
  const query = useEditor(visitId, allowed);
  const editor = query.data;
  const navBar = <NavBar testID="hk-admin-editor-nav" title="Edit visit" leading={BACK} />;

  if (allowed && visitId === null) {
    return (
      <Screen testID="hk-admin-editor-screen" navBar={navBar}>
        <EmptyState
          testID="hk-admin-editor-invalid"
          icon="alert"
          tone="sand"
          title="This link does not name a visit"
          message="Open the visit from the dashboard or the rooms board."
          action={{ label: 'Go back', onPress: leave }}
        />
      </Screen>
    );
  }

  if (editor?.visit && !isGone(query)) return <VisitEditorForm key={editor.visit.id} editor={editor} query={query} />;

  return (
    <AdminBoard
      testID="hk-admin-editor"
      navBar={navBar}
      allowed={allowed}
      query={query}
      errorTitle="Couldn't load this visit"
      notFound={VISIT_GONE}
      skeleton={
        <>
          <SkeletonRow count={4} card lines={2} accessibilityLabel="Loading the visit" />
          <SkeletonRow count={3} card lines={1} accessibilityLabel="Loading the form" />
        </>
      }
    >
      {(data: Editor) => (
        <Group>
          <EmptyState testID="hk-admin-editor-missing" icon="alert" tone="sand" title="Couldn't load this visit" message="The visit is not in a shape this app can edit." />
        </Group>
      )}
    </AdminBoard>
  );
}
