import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch, type FieldPath } from 'react-hook-form';

import { formatDate } from '@/features/datetime';
import { FactsCard, FormScreen, applyFieldErrors, useSubmit } from '@/features/workflow';
import { useIsSharedDevice, useSession } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { getNetMonitor, useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  Card,
  Field,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  ProgressBar,
  Screen,
  Section,
  Segmented,
  SkeletonRow,
  Stepper,
  Text,
  haptic,
  toast,
  useTheme,
} from '@/ui';

import { ItemSheet } from '../components/ItemSheet';
import { ItemsList } from '../components/ItemsList';
import { clearDraft, isStillQueued, loadDraft, saveDraft, type Draft } from '../draft';
import { useBindGatePassClient, useGoBack } from '../hooks';
import { REJECTED_FALLBACK, createdMessage, enqueueCreate, keepRefusedCreate, watchCreate, type CreateOutcome, type CreateWatch } from '../outbox';
import {
  EMPTY_FORM,
  FORM_FIELD_NAMES,
  MAX_ITEMS,
  MAX_PACKAGES,
  MAX_TEXT,
  REFERENCE_LABELS,
  REFERENCE_TYPES,
  STEP_FIELDS,
  STEP_TITLES,
  buildCreateBody,
  hasContent,
  mapServerFields,
  passFormSchema,
  type ItemValues,
  type PassFormValues,
  type ReferenceType,
  type StepNumber,
} from '../schemas';
import { itemsLabel } from '../stage';

/** How long after the last change the draft is written. */
export const DRAFT_SAVE_MS = 500;
export const FORM_TITLE = 'New gate pass';
export const OFFLINE_SAVED_MESSAGE = 'Saved on this phone. It will be sent when you are back online.';
export const STILL_SENDING_MESSAGE = 'Still sending. You will see it in the list once it is through.';
export const DRAFT_SAVED_MESSAGE = 'Draft saved on this phone';
export const NEXT_LABELS: Record<StepNumber, string> = { 1: 'Next: items', 2: 'Next: review', 3: 'Create gate pass' };

const REFERENCE_OPTIONS = REFERENCE_TYPES.map((value) => ({ value, label: REFERENCE_LABELS[value] }));

/**
 * `/m/gate_pass/new`: a new gate pass in three steps (GP-02): the reference and the supplier; the items (each edited in a sheet,
 * at least one, at most 50); a review and "Create gate pass". A progress line shows where the person is. Every step is checked
 * before the next one opens, with the same rules as the server.
 *
 * What is typed is kept on the phone as a draft (per person, never on a shared phone) and offered when the form is opened again.
 * The create goes through the outbox: online, the form waits a few seconds for the server's answer, so a refusal lands under the
 * inputs; offline (or when the network is slow) the pass stays queued and the form closes.
 */
export function NewPassScreen() {
  const allowed = useCan('gate_pass.create');
  const goBack = useGoBack();
  if (!allowed) {
    return (
      <Screen testID="gate-pass-new-forbidden-screen" navBar={<NavBar title={FORM_TITLE} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
        <ForbiddenState testID="gate-pass-new-forbidden" />
      </Screen>
    );
  }
  return <PassForm />;
}

/** A form field's error sentence, or undefined. */
function messageOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { message } = error as { message?: unknown };
  return typeof message === 'string' && message !== '' ? message : undefined;
}

function PassForm() {
  useBindGatePassClient();
  const { space } = useTheme();
  const goBack = useGoBack();
  const online = useIsOnline();
  const session = useSession();
  const shared = useIsSharedDevice();
  const userId = session.userId;
  const keepsDraft = !shared && userId !== null;

  const form = useForm<PassFormValues>({ resolver: zodResolver(passFormSchema), defaultValues: EMPTY_FORM });
  const { control, formState } = form;
  const [step, setStep] = useState<StepNumber>(1);
  const [offer, setOffer] = useState<Draft | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [editing, setEditing] = useState<{ item: ItemValues | null } | null>(null);
  const addButton = useRef<View>(null);
  // The control that opened the item sheet ("Add item" or the row of the item), so focus goes back to it when the sheet closes.
  const sheetOpener = useRef<View | null>(null);

  // The form can go away while a create waits for its answer (the iOS back swipe stays on while sending). Then the wait is
  // given up, so the outbox handler shows the answer, and the create stops touching the form and the navigation.
  const mounted = useRef(true);
  const activeWatch = useRef<CreateWatch | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeWatch.current?.cancel();
      activeWatch.current = null;
    };
  }, []);

  // --- The draft -------------------------------------------------------------------------------------------------------

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!keepsDraft || userId === null) {
        setDraftReady(true);
        return;
      }
      const draft = await loadDraft(userId);
      // A pass sent from this draft that is still on its way is not offered again: it would invite a second one.
      const waiting = draft?.queuedId ? await isStillQueued(draft.queuedId) : false;
      if (!alive) return;
      if (draft && !waiting) setOffer(draft);
      setDraftReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [keepsDraft, userId]);

  const resume = () => {
    if (!offer) return;
    form.reset(offer.values);
    setStep(offer.step);
    if (offer.serverFields) applyFieldErrors(form, { fields: offer.serverFields }, { only: FORM_FIELD_NAMES });
    setOffer(null);
  };

  const startAgain = () => {
    if (userId !== null) void clearDraft(userId);
    setOffer(null);
  };

  const values = useWatch({ control });

  // Set once the form has said goodbye (the pass was sent or queued, or the person closed it): nothing may write the draft after
  // that, or the form that is going away would bring back a draft the create just cleared.
  const leaving = useRef(false);

  /** Sends the pass. Online it waits for the answer; otherwise it leaves the pass queued. */
  const create = async (): Promise<void> => {
    const current = form.getValues();
    const checked = passFormSchema.safeParse(current);
    if (!checked.success) {
      // Something slipped through (a draft from an older version): send the person to the step that has it.
      setStep(checked.error.issues.some((issue) => issue.path[0] !== 'items') ? 1 : 2);
      await form.trigger();
      return;
    }

    const body = buildCreateBody(current);
    const watch = watchCreate(body);
    activeWatch.current = watch;
    try {
      await sendCreate(current, body, watch);
    } finally {
      if (activeWatch.current === watch) activeWatch.current = null;
    }
  };

  /** What a create does once its body is ready. Every step after a wait first checks that the form is still there. */
  const sendCreate = async (current: PassFormValues, body: ReturnType<typeof buildCreateBody>, watch: CreateWatch): Promise<void> => {
    const entryId = await enqueueCreate(body);
    if (entryId === null) {
      watch.cancel();
      return;
    }
    // The pass is safe in the outbox now. The draft stays until the server has it, marked with the entry. This is written even
    // when the form has gone, so the draft is not offered again while its pass is still on the way.
    if (keepsDraft && userId !== null) await saveDraft(userId, { step: 3, values: current, queuedId: entryId });
    if (!mounted.current) return;

    if (!getNetMonitor().isOnline()) {
      watch.cancel();
      toast({ message: OFFLINE_SAVED_MESSAGE, tone: 'info' });
      leaving.current = true;
      goBack();
      return;
    }

    const outcome = await watch.result;
    if (!mounted.current) {
      await answerWhenGone(outcome, body);
      return;
    }
    if (outcome.kind === 'done') {
      if (userId !== null) await clearDraft(userId);
      toast({ message: createdMessage(outcome.pass?.number ?? ''), tone: 'success' });
      leaving.current = true;
      goBack();
      return;
    }
    if (outcome.kind === 'timeout') {
      toast({ message: STILL_SENDING_MESSAGE, tone: 'info' });
      leaving.current = true;
      goBack();
      return;
    }

    // The server refused it for good: the draft goes back to being a draft, and the messages land under the inputs.
    if (keepsDraft && userId !== null) await saveDraft(userId, { step: 3, values: current });
    haptic('error');
    const mapped = mapServerFields(outcome.error.fields);
    const placed = applyFieldErrors(form, { fields: mapped.fields }, { only: FORM_FIELD_NAMES });
    if (placed && mapped.step !== null) setStep(mapped.step);
    else toast({ message: outcome.error.message?.trim() || REJECTED_FALLBACK, tone: 'danger' });
  };

  /**
   * The answer reached a form that has just gone. Unmounting gave up the wait, so a later answer goes to the outbox handler; this
   * covers one that came in the same moment: it says so in a toast, and a refusal is kept as a draft with the server's messages.
   * It never navigates: the screen the person went back to is not this form's to close.
   */
  const answerWhenGone = async (outcome: CreateOutcome, body: ReturnType<typeof buildCreateBody>): Promise<void> => {
    if (outcome.kind === 'done') {
      if (userId !== null) await clearDraft(userId);
      toast({ message: createdMessage(outcome.pass?.number ?? ''), tone: 'success' });
    } else if (outcome.kind === 'rejected' && userId !== null) {
      await keepRefusedCreate(userId, body, outcome.error);
    } else if (outcome.kind === 'rejected') {
      toast({ message: outcome.error.message?.trim() || REJECTED_FALLBACK, tone: 'danger' });
    }
  };


  const { submit, busy } = useSubmit(() => create(), { form });
  const saving = keepsDraft && draftReady && offer === null && !busy;

  // The draft follows what is typed, a moment after the last change.
  useEffect(() => {
    if (!saving || userId === null) return undefined;
    const timer = setTimeout(() => {
      if (!leaving.current) void saveDraft(userId, { step, values: form.getValues() });
    }, DRAFT_SAVE_MS);
    return () => clearTimeout(timer);
  }, [saving, userId, values, step, form]);

  // The last words before the screen goes away are saved at once, not after the pause.
  const flush = useRef<(() => void) | null>(null);
  useEffect(() => {
    flush.current =
      saving && userId !== null
        ? () => {
            if (!leaving.current) void saveDraft(userId, { step, values: form.getValues() });
          }
        : null;
  });
  useEffect(
    () => () => {
      flush.current?.();
    },
    [],
  );

  const close = useCallback(() => {
    if (keepsDraft && userId !== null && offer === null && hasContent(form.getValues())) {
      void saveDraft(userId, { step, values: form.getValues() });
      toast({ message: DRAFT_SAVED_MESSAGE, tone: 'info' });
    }
    leaving.current = true;
    goBack();
  }, [keepsDraft, userId, offer, form, step, goBack]);

  // --- The steps -------------------------------------------------------------------------------------------------------

  const next = async () => {
    if (step === 3) {
      await submit();
      return;
    }
    const names = [...STEP_FIELDS[step]] as FieldPath<PassFormValues>[];
    const valid = await form.trigger(names, { shouldFocus: true });
    if (valid) setStep((current) => (current === 1 ? 2 : 3));
  };

  // --- The items -------------------------------------------------------------------------------------------------------

  const items = (values.items ?? []) as ItemValues[];

  const saveItem = (item: ItemValues) => {
    const current = form.getValues('items');
    const exists = current.some((entry) => entry.key === item.key);
    form.setValue('items', exists ? current.map((entry) => (entry.key === item.key ? item : entry)) : [...current, item], { shouldDirty: true });
    form.clearErrors('items');
    setEditing(null);
  };

  const removeItem = (item: ItemValues) => {
    const current = form.getValues('items');
    const index = current.findIndex((entry) => entry.key === item.key);
    if (index < 0) return;
    form.setValue('items', current.filter((entry) => entry.key !== item.key), { shouldDirty: true });
    toast.undo('Item removed', () => {
      const now = form.getValues('items');
      if (now.some((entry) => entry.key === item.key)) return;
      const at = Math.min(index, now.length);
      form.setValue('items', [...now.slice(0, at), item, ...now.slice(at)], { shouldDirty: true });
    });
  };

  // --- What each step shows ----------------------------------------------------------------------------------------------

  const referenceType = (values.referenceType ?? EMPTY_FORM.referenceType) as ReferenceType;
  const itemsError = messageOf(formState.errors.items) ?? messageOf(formState.errors.items?.root);

  const stepOne = (
    <>
      <Group>
        <Section title="Reference">
          <View style={{ gap: space.md }}>
            <Controller
              control={control}
              name="referenceType"
              render={({ field }) => (
                <Segmented
                  testID="gate-pass-reference-type"
                  accessibilityLabel="Reference type"
                  options={REFERENCE_OPTIONS}
                  value={field.value}
                  onChange={(value) => field.onChange(value)}
                />
              )}
            />
            <Controller
              control={control}
              name="referenceValue"
              render={({ field, fieldState }) => (
                <Field
                  testID="gate-pass-reference-value"
                  label={REFERENCE_LABELS[referenceType]}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  error={fieldState.error?.message}
                  maxLength={MAX_TEXT}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  returnKeyType="next"
                />
              )}
            />
          </View>
        </Section>
      </Group>
      <Group>
        <Section title="Supplier">
          <View style={{ gap: space.sm }}>
            <Controller
              control={control}
              name="supplierBusinessName"
              render={({ field, fieldState }) => (
                <Field
                  testID="gate-pass-supplier"
                  label="Business name"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  error={fieldState.error?.message}
                  maxLength={MAX_TEXT}
                  autoCapitalize="words"
                  returnKeyType="next"
                />
              )}
            />
            <Controller
              control={control}
              name="supplierContactPerson"
              render={({ field, fieldState }) => (
                <Field
                  testID="gate-pass-contact-person"
                  label="Contact person"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  error={fieldState.error?.message}
                  maxLength={MAX_TEXT}
                  autoCapitalize="words"
                  returnKeyType="next"
                />
              )}
            />
            <Controller
              control={control}
              name="supplierContact"
              render={({ field, fieldState }) => (
                <Field
                  testID="gate-pass-contact"
                  label="Phone or e-mail"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  error={fieldState.error?.message}
                  maxLength={MAX_TEXT}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                />
              )}
            />
          </View>
        </Section>
      </Group>
      <Group>
        <Section title="Packages">
          <Controller
            control={control}
            name="totalPackages"
            render={({ field, fieldState }) => (
              <View style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
                  <Text role="body" style={{ flexShrink: 1 }}>
                    Total packages
                  </Text>
                  <Stepper
                    testID="gate-pass-packages"
                    label="packages"
                    value={field.value}
                    min={1}
                    max={MAX_PACKAGES}
                    onChange={(next) => field.onChange(next)}
                  />
                </View>
                {fieldState.error?.message ? (
                  <Text role="caption" tone="danger" accessibilityLiveRegion="polite">
                    {fieldState.error.message}
                  </Text>
                ) : null}
              </View>
            )}
          />
        </Section>
      </Group>
    </>
  );

  const stepTwo = (
    <Group>
      <Section title="Items" aside={`${items.length} of ${MAX_ITEMS}`}>
        <View style={{ gap: space.md }}>
          {items.length > 0 ? (
            <ItemsList
              items={items}
              onEdit={(item, opener) => {
                sheetOpener.current = opener;
                setEditing({ item });
              }}
              onRemove={removeItem}
            />
          ) : (
            <Card padded>
              <Text role="callout" tone="muted" testID="gate-pass-no-items">
                No items yet. Add each thing that leaves with the pass.
              </Text>
            </Card>
          )}
          {itemsError ? (
            <Text role="caption" tone="danger" testID="gate-pass-items-error" accessibilityLiveRegion="polite">
              {itemsError}
            </Text>
          ) : null}
          <Button
            ref={addButton}
            testID="gate-pass-add-item"
            variant={items.length === 0 ? 'primary' : 'secondary'}
            icon="plus"
            label="Add item"
            disabled={items.length >= MAX_ITEMS}
            block
            onPress={() => {
              sheetOpener.current = addButton.current;
              setEditing({ item: null });
            }}
          />
          {items.length >= MAX_ITEMS ? (
            <Text role="caption" tone="muted">
              A gate pass holds at most {MAX_ITEMS} items.
            </Text>
          ) : null}
        </View>
      </Section>
    </Group>
  );

  const review = (
    <>
      <FactsCard
        testID="gate-pass-review-facts"
        facts={[
          { label: REFERENCE_LABELS[referenceType], value: (values.referenceValue ?? '').trim() },
          { label: 'Supplier', value: (values.supplierBusinessName ?? '').trim() },
          { label: 'Contact person', value: (values.supplierContactPerson ?? '').trim() },
          { label: 'Contact', value: (values.supplierContact ?? '').trim() },
          { label: 'Packages', value: String(values.totalPackages ?? 1) },
          { label: 'Date', value: formatDate(new Date()) },
        ]}
      />
      <Group>
        <Section title={`Items · ${itemsLabel(items.length)}`}>
          <ItemsList items={items} testID="gate-pass-review-items" />
        </Section>
      </Group>
      <Group footer="Purchasing & Store approves first, then Finance, then Security. You can follow it in the list.">
        {!online ? (
          <Banner
            testID="gate-pass-review-offline"
            tone="warn"
            icon="cloud-off"
            title="You are offline"
            message="The pass is saved on this phone and sent when you are back online."
          />
        ) : null}
      </Group>
    </>
  );

  const content = !draftReady ? (
    <Group>
      <SkeletonRow testID="gate-pass-new-skeleton" count={3} leading="square" card />
    </Group>
  ) : offer ? (
    <Group>
      <Card padded testID="gate-pass-draft-offer" style={{ gap: space.md }}>
        <Text role="section" tone="lagoon">
          Continue your draft?
        </Text>
        <Text role="callout" tone="muted">
          {draftSummary(offer)}
        </Text>
        <View style={{ gap: space.sm }}>
          <Button testID="gate-pass-draft-continue" label="Continue draft" icon="pencil" block onPress={resume} />
          <Button testID="gate-pass-draft-discard" variant="secondary" label="Start again" block onPress={startAgain} />
        </View>
      </Card>
    </Group>
  ) : (
    <>
      <View style={{ paddingHorizontal: space.gutter + space.xs, paddingBottom: space.lg, gap: space.sm }}>
        <Text role="subhead" tone="muted" testID="gate-pass-step-line">
          {`Step ${step} of 3 · ${STEP_TITLES[step]}`}
        </Text>
        <ProgressBar testID="gate-pass-progress" value={step / 3} accessibilityLabel="New gate pass progress" valueText={`Step ${step} of 3: ${STEP_TITLES[step]}`} />
      </View>
      {!online ? <OfflineBanner testID="gate-pass-new-offline" status="offline" style={{ marginHorizontal: space.gutter, marginBottom: space.md }} /> : null}
      {step === 1 ? stepOne : step === 2 ? stepTwo : review}
      {step > 1 ? (
        <Group>
          <Button
            testID="gate-pass-back"
            variant="secondary"
            label={`Back to ${STEP_TITLES[(step - 1) as StepNumber].toLowerCase()}`}
            block
            disabled={busy}
            onPress={() => setStep((current) => (current === 3 ? 2 : 1))}
          />
        </Group>
      ) : null}
    </>
  );

  return (
    <>
      <FormScreen
        testID="gate-pass-new-screen"
        title={FORM_TITLE}
        // A kept draft needs no "Discard?" question: leaving saves it. A shared phone keeps none, so there the question stays.
        dirty={!keepsDraft && formState.isDirty}
        onClose={close}
        submitLabel={NEXT_LABELS[step]}
        submitIcon={step === 3 ? 'check' : undefined}
        submitting={busy}
        submitDisabled={!draftReady || offer !== null}
        onSubmit={() => void next()}
      >
        {content}
      </FormScreen>
      <ItemSheet
        visible={editing !== null}
        item={editing?.item ?? null}
        opener={sheetOpener}
        onClose={() => setEditing(null)}
        onSave={saveItem}
      />
    </>
  );
}

/** "Started Sun 22 Nov 2026 · Acme · 3 items". */
export function draftSummary(draft: Draft): string {
  const parts = [
    draft.savedAt > 0 ? `Saved ${formatDate(draft.savedAt)}` : 'Saved on this phone',
    draft.values.supplierBusinessName.trim(),
    draft.values.items.length === 0 ? 'No items yet' : itemsLabel(draft.values.items.length),
  ].filter((part) => part !== '');
  return `You started a gate pass that was not sent. ${parts.join(' · ')}.`;
}
