import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { formatTime, nowMvt } from '@/features/datetime';
import { useIsOnline } from '@/lib/net';
import { Banner, Card, Chip, FloatingActionBar, Pill, Sheet, Text, TextArea, haptic, useTheme, type SheetProps } from '@/ui';

import { CORRECTIVE_MIN, type ChecklistItem, type FormDef, type FsmsEntry, type FsmsSlot, type FsmsTile, type StaffMember } from '../../schemas';
import { dismissEntry, sendSaveEntry, useBindFsmsClient, type QueuedLine } from '../../outbox';
import {
  buildSaveBody,
  checkEdit,
  correctiveOk,
  fieldError,
  fieldsFor,
  initialValues,
  missingRequired,
  type FormState,
} from '../entryForm';
import { periodLabel } from '../dates';
import { isUnavailableError, serverSentence, useEvaluate } from '../hooks';
import { flagLook } from '../status';
import { FieldRenderer } from './FieldRenderer';
import { ReasonPanel } from './ReasonSheet';

type OpenerRef = NonNullable<SheetProps['opener']>;

/** What the form is for: the tile, its definition, and optionally a line to change, the expected check, or a refused line to send again. */
export interface EntryTarget {
  tile: FsmsTile;
  form: FormDef;
  /** A saved line to change. */
  entry?: FsmsEntry | null;
  /** The expected check this line is for: its time and team member start the form. */
  slot?: FsmsSlot | null;
  /** A line the server refused, sent again with its values. The refused entry is forgotten once the new one is saved. */
  retry?: QueuedLine | null;
}

export interface EntryFormSheetProps {
  visible: boolean;
  /** The person closed the sheet (swipe down, scrim, Cancel, back), or the line was saved. Set `visible` to false here. */
  onClose: () => void;
  target: EntryTarget | null;
  outletId: number;
  /** The day of the board, `Y-m-d`. */
  date: string;
  /** Today, `Y-m-d`. */
  today: string;
  staff: readonly StaffMember[];
  checklist: readonly ChecklistItem[];
  /** The person may fill this form in here (`fsms.enter`, the form in `me.forms`, and the tile says `can_enter`). False: no Save at all. */
  canSave: boolean;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: OpenerRef;
  /** The line was put in the outbox. */
  onSaved?: () => void;
  testID?: string;
}

/** The quick answers for a corrective action (the website's chips): one tap instead of typing with wet hands. */
export const QUICK_ACTIONS = [
  'Informed the manager, maintenance called',
  'Reheated to 74°C',
  'Food discarded',
  'Rechecked after 30 minutes: in limit',
  'Cleaned again',
  'Solution remade and retested',
] as const;

/** A bar that sits in the flow at the end of the form: a sheet scrolls its content, so the bar cannot float over it. */
const IN_FLOW = { position: 'relative', left: 0, right: 0, bottom: 0 } as const;

/** The sentence under a failed check the server refused for a reason that will not go away by itself. */
const UNCHECKED_FALLBACK = "We couldn't check these values.";

interface FormProps extends Omit<EntryFormSheetProps, 'visible' | 'target' | 'opener'> {
  target: EntryTarget;
}

/**
 * The entry form: every field of the form's definition, the server's live judgement of what is typed (limits, flags and a
 * blocking sentence, asked 400 ms after the last key), a corrective action when the reading is a deviation, and Save.
 * It is mounted afresh every time the sheet opens (the owner keys it), so it always starts from the tile.
 */
function EntryForm({ target, outletId, date, today, staff, checklist, canSave, onClose, onSaved, testID = 'fsms-entry' }: FormProps) {
  const { space } = useTheme();
  const client = useBindFsmsClient();
  const online = useIsOnline();
  const { tile, form, entry = null, slot = null, retry = null } = target;
  const fields = useMemo(() => fieldsFor(form, tile), [form, tile]);
  const retryBody = retry?.body ?? null;
  // A refused line that changed a recorded value is sent again with its reason; the server wants one.
  const editingId = entry?.id ?? retryBody?.entry_id ?? null;

  const [values, setValues] = useState<FormState>(() =>
    // The clock is read as the form opens, as the website does. The board's own time is the moment the board was last read, and a
    // board left open for an hour would stamp a new line an hour back: a wrong check time, which the server also marks "entered late".
    initialValues(fields, { entry, values: retryBody?.data ?? null, slot, now: date === today ? formatTime(nowMvt()) : null, today: date === today }),
  );
  const [corrective, setCorrective] = useState(entry?.corrective_action ?? retryBody?.corrective_action ?? '');
  // The reason is kept here, not in the panel that asks for it: going back to the form and returning must not lose what was written.
  const [reason, setReason] = useState(retryBody?.reason ?? '');
  const [pane, setPane] = useState<'form' | 'reason'>('form');
  const [saving, setSaving] = useState(false);

  const evaluation = useEvaluate({
    form: form.type,
    outletId,
    unitId: tile.unit_id,
    date,
    recordId: tile.record?.id ?? null,
    values,
    enabled: online && canSave,
  });

  const verdict = evaluation.current ? evaluation.verdict : null;
  const unavailable = !online || (evaluation.error !== null && isUnavailableError(evaluation.error));
  const refusal = evaluation.error !== null && !isUnavailableError(evaluation.error) ? (serverSentence(evaluation.error) ?? UNCHECKED_FALLBACK) : null;
  const blocking = verdict?.blocking ?? null;
  const deviation = verdict?.flag === 'deviation';
  const warning = verdict?.flag === 'warning';

  const missing = missingRequired(fields, values);
  const errors: Record<string, string | null> = {};
  for (const field of fields) errors[field.name] = fieldError(field, values[field.name]);
  const hasError = Object.values(errors).some((sentence) => sentence !== null);
  const edit = entry ? checkEdit(fields, entry, values, corrective) : null;
  const needsReason = (edit?.needsReason ?? false) || (retry !== null && editingId !== null);
  const judged = verdict !== null || unavailable;
  const correctiveShown = deviation || (unavailable && canSave);
  const correctiveMissing = deviation && !correctiveOk(corrective);
  const ready =
    canSave && !saving && judged && !blocking && !refusal && missing.length === 0 && !hasError && !correctiveMissing && !(edit?.unchanged ?? false);

  const change = (name: string, value: FormState[string]) => setValues((previous) => ({ ...previous, [name]: value }));

  const commit = async (why?: string) => {
    setSaving(true);
    const body = buildSaveBody({
      tile,
      outletId,
      date,
      fields,
      values,
      // A corrective action belongs to a deviation; offline, where the verdict is not known, what was typed is kept for the server to judge.
      // A line that is being changed sends the corrective action it was recorded with, as the website does: the server stores what is
      // sent and nothing when nothing is sent, so a deviation changed to an in-limit reading would otherwise lose it.
      corrective: deviation || unavailable || editingId !== null ? corrective : '',
      reason: why,
      entryId: editingId,
    });
    const id = await sendSaveEntry(client, body);
    setSaving(false);
    if (id === null) {
      setPane('form');
      return;
    }
    if (retry) await dismissEntry(retry.entry.id);
    haptic('success');
    onSaved?.();
    onClose();
  };

  const save = () => {
    if (!ready) return;
    if (needsReason) {
      setPane('reason');
      return;
    }
    void commit(undefined);
  };

  if (pane === 'reason') {
    return (
      <ReasonPanel
        testID={`${testID}-reason`}
        prompt="Why are you changing a value that was already recorded?"
        confirmLabel="Save change"
        value={reason}
        onChange={setReason}
        busy={saving}
        onBack={() => setPane('form')}
        onSubmit={() => void commit(reason)}
      />
    );
  }

  const status = (() => {
    if (!canSave) return null;
    if (missing.length > 0) return { label: `Fill in ${missing[0].label.toLowerCase()}`, icon: 'pencil' as const, tone: 'grey' as const };
    if (edit?.unchanged) return { label: 'Nothing has changed yet', icon: 'info' as const, tone: 'grey' as const };
    if (verdict) return flagLook(verdict.flag);
    if (unavailable) return { label: 'Not checked yet', icon: 'cloud-off' as const, tone: 'grey' as const };
    return { label: 'Checking…', icon: 'clock' as const, tone: 'grey' as const };
  })();

  return (
    <View testID={testID} style={{ gap: space.lg, paddingBottom: space.sm }}>
      {!canSave ? (
        <Banner
          testID={`${testID}-readonly`}
          tone="warn"
          icon="info"
          title="You can look at this form but not fill it in."
          message="To fill it in, ask an FSMS admin to give you this form."
        />
      ) : null}

      {form.rule ? (
        <Card padded>
          <Text role="subhead" tone="muted" testID={`${testID}-rule`}>
            {form.rule}
          </Text>
        </Card>
      ) : null}

      {fields.map((field) => (
        <FieldRenderer
          key={field.name}
          field={field}
          value={values[field.name]}
          onChange={(value) => change(field.name, value)}
          staff={staff}
          checklist={checklist}
          disabled={!canSave || saving}
          error={errors[field.name]}
          testID={`${testID}-field-${field.name}`}
        />
      ))}

      {blocking ? <Banner testID={`${testID}-blocking`} tone="danger" icon="alert" title={blocking} /> : null}
      {refusal ? <Banner testID={`${testID}-refused`} tone="danger" icon="alert" title={refusal} /> : null}

      {deviation && !blocking ? (
        <Banner
          testID={`${testID}-deviation`}
          tone="danger"
          icon="alert"
          title="Corrective action required before saving"
          message={(verdict?.messages ?? []).join('\n') || undefined}
        />
      ) : null}
      {warning ? (
        <Banner
          testID={`${testID}-warning`}
          tone="warn"
          icon="info"
          title="Outside the target but inside the limit"
          message="It will be saved and shown as outside target."
        />
      ) : null}
      {unavailable && canSave ? (
        <Banner
          testID={`${testID}-unchecked`}
          tone="warn"
          icon="cloud-off"
          title={online ? UNCHECKED_FALLBACK : 'You are offline, so this has not been checked'}
          message="You can still save it. The server checks it when it is sent, and tells you on the tile if it needs a corrective action."
        />
      ) : null}

      {correctiveShown ? (
        <View style={{ gap: space.sm }}>
          <TextArea
            testID={`${testID}-corrective`}
            label={deviation ? 'Corrective action' : 'Corrective action (if a limit was missed)'}
            placeholder="What did you do about it?"
            value={corrective}
            onChange={setCorrective}
            maxLength={300}
            minHeight={88}
            disabled={!canSave || saving}
            hint={deviation && correctiveMissing ? `Write at least ${CORRECTIVE_MIN} characters.` : undefined}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {QUICK_ACTIONS.map((quick) => (
              <Chip
                key={quick}
                testID={`${testID}-quick-${QUICK_ACTIONS.indexOf(quick)}`}
                label={quick}
                selected={false}
                disabled={!canSave || saving}
                onPress={() => setCorrective((text) => (text.trim() === '' ? quick : `${text.trim().replace(/\.$/, '')}. ${quick}`))}
              />
            ))}
          </View>
        </View>
      ) : null}

      {status ? (
        <View accessibilityLiveRegion="polite" style={{ alignSelf: 'flex-start' }}>
          <Pill testID={`${testID}-status`} label={status.label} icon={status.icon} tone={status.tone} />
        </View>
      ) : null}

      {canSave ? (
        <FloatingActionBar
          testID={`${testID}-bar`}
          style={IN_FLOW}
          secondary={{ label: 'Cancel', onPress: onClose }}
          primary={{
            label: edit ? 'Save change' : 'Save',
            icon: 'check',
            disabled: !ready,
            loading: saving,
            loadingLabel: 'Saving…',
            onPress: save,
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * The entry form in a sheet (large): one line of a form, built from the server's definition of it (every field kind of
 * `FsmsForms`), judged live by the server while typing, saved through the outbox. A new line starts empty, except the time field
 * that says `now`: it starts at the resort's clock as the form opens (the phone's clock, in Maldives time), never at the time the
 * board was last read. A saved line starts from its values and asks for a reason before a recorded value changes.
 *
 * A person who may not fill the form in sees it read-only, with no Save.
 */
export function EntryFormSheet({ visible, onClose, target, opener, ...form }: EntryFormSheetProps) {
  // The form starts over each time the sheet opens: what was typed for the last visit must not carry over. (State adjusted while
  // rendering, React's way to reset state when a value changes.)
  const [opening, setOpening] = useState(0);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setOpening((count) => count + 1);
  }

  const slot = target?.slot ?? null;
  const subtitle = target
    ? [target.tile.title, slot?.label ? `${slot.label}${slot.time ? ` · ${slot.time}` : ''}` : null, periodLabel(target.tile.cadence, target.tile.date)]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  return (
    <Sheet
      visible={visible && target !== null}
      onClose={onClose}
      title={target ? (target.entry ? `Change ${target.form.short || target.form.label}` : target.form.label) : undefined}
      subtitle={subtitle}
      opener={opener}
      detents={['large']}
      accessibilityLabel="Entry form"
    >
      {target ? <EntryForm key={opening} target={target} onClose={onClose} {...form} /> : null}
    </Sheet>
  );
}
