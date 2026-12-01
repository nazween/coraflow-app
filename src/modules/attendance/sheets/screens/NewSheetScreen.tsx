import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { SignaturePad, StaffPicker, type Person, type SignaturePadHandle } from '@/features/opskit';
import { isApiError, newIdempotencyKey } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  Button,
  Card,
  CheckRow,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Icon,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { createSheet } from '../../api';
import { afterWriteKeys, sheetKey } from '../../keys';
import { MESSAGE_PERIOD_REQUIRED, MESSAGE_SIGNATURE_REQUIRED, type CreateBody, type Period } from '../../schemas';
import { ContentScroll } from '../components/ContentScroll';
import { dayCount, signatureFailureSentence } from '../format';
import { isForbiddenError, useGoBack, useNewSheetForm, useReplace, sheetRoute } from '../hooks';

const OFFLINE: ErrorLike = { code: 'network' };
const STAFF_LIMIT = 50;

/** What the server may complain about in this form, under the field it belongs to. */
interface FieldErrors {
  period_start?: string;
  signature?: string;
  for_user?: string;
}

function periodCaption(period: Period, current: string | null): string {
  const kind = period.key === current ? 'Current period' : current !== null && period.key < current ? 'Previous period' : 'Next period';
  return `${kind} · ${dayCount(period)} days`;
}

function matches(person: Person, query: string): boolean {
  const text = query.trim().toLowerCase();
  if (text === '') return true;
  return [person.name, person.staff_id, person.department ?? ''].some((part) => part.toLowerCase().includes(text));
}

/**
 * A new sheet (ATT-02): choose one of the periods on offer, then sign with the pad, or tick "Use my last signature" when the server has
 * one. Sysadmin may start a sheet for a staff member (a picker over the server's list); that person's own signature is used when they
 * have one, and the pad shows only for a person who has none. Starting a sheet needs the server's answer, so it is online only. What
 * the server refuses is shown under the field it belongs to.
 */
export function NewSheetScreen() {
  const { space } = useTheme();
  const client = useQueryClient();
  const goBack = useGoBack();
  const replace = useReplace();
  const online = useIsOnline();
  const canUse = useCan('attendance.use');
  const canPick = useCan('attendance.create_for');

  const pad = useRef<SignaturePadHandle>(null);
  // True from a tap on Start until its request is over, so a second tap meanwhile (while the drawing is still being read) starts nothing.
  const submitting = useRef(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  // The row that opens the staff picker: screen reader focus goes back to it when the picker closes.
  const staffRow = useRef<View>(null);
  const [forStaff, setForStaff] = useState<Person | null>(null);
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [useLast, setUseLast] = useState(true);
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  const own = useNewSheetForm(null, canUse);
  const other = useNewSheetForm(forStaff?.staff_id ?? null, canUse && forStaff !== null);
  const query = forStaff ? other : own;
  const choices = useMemo(() => own.data?.staff_choices ?? other.data?.staff_choices ?? [], [own.data, other.data]);

  // A new person starts a new choice: the periods are theirs, and an old complaint is not about them.
  const chooseStaff = (person: Person | null) => {
    setForStaff(person);
    setChosen(null);
    setErrors({});
    attempt.current = null;
  };

  const nav = (
    <NavBar testID="attendance-new-nav" title="New sheet" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />
  );

  const body = (content: React.ReactNode) => (
    <Screen testID="attendance-new-screen" scroll="list" navBar={nav}>
      <ContentScroll testID="attendance-new-scroll" scrollEnabled={!drawing} gap={space.xl} bottomPadding={space.xxl}>
        {content}
      </ContentScroll>
    </Screen>
  );

  if (!canUse) {
    return body(<ForbiddenState testID="attendance-new-forbidden" />);
  }
  // The first read decides the whole screen. Choosing another person only changes the periods under it, so the picker stays where it is.
  if (own.data === undefined) {
    if (own.isError && isForbiddenError(own.error)) return body(<ForbiddenState testID="attendance-new-forbidden" />);
    if (own.isError) {
      return body(
        <ErrorState
          testID="attendance-new-error"
          title="Couldn't load the periods"
          error={own.error as ErrorLike}
          onRetry={() => void own.refetch()}
          retrying={own.isRefetching}
        />,
      );
    }
    if (!online || own.fetchStatus === 'paused') {
      return body(<ErrorState testID="attendance-new-offline" title="Couldn't load the periods" error={OFFLINE} onRetry={() => void own.refetch()} retrying={false} />);
    }
    return body(<SkeletonRow testID="attendance-new-skeleton" count={3} leading="circle" card />);
  }

  const form = query.data;
  const selected = form ? (chosen ?? form.selected ?? form.periods[0]?.key ?? null) : null;
  const hasLast = form?.has_last_signature ?? false;
  // The pad shows unless a signature on file is used: always for somebody else's sheet that has one, by choice for one's own.
  const usingLast = hasLast && (forStaff !== null || useLast);
  const name = forStaff?.name ?? '';

  /** Reads the drawing and asks the server for the sheet. */
  const startSheet = async () => {
    const next: FieldErrors = {};
    if (selected === null) next.period_start = MESSAGE_PERIOD_REQUIRED;
    let signature: string | null = null;
    if (!usingLast) {
      try {
        signature = (await pad.current?.toDataUrl()) ?? null;
      } catch (error) {
        // The pad could not make a picture of the drawing: its sentence goes under the pad, and nothing is sent.
        setErrors((current) => ({ ...current, signature: signatureFailureSentence(error) }));
        return;
      }
      if (!signature) next.signature = MESSAGE_SIGNATURE_REQUIRED;
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || selected === null) return;
    if (!requireOnline(() => undefined, { toast })) return;

    const request: CreateBody = {
      period_start: selected,
      ...(forStaff ? { for_user: forStaff.staff_id } : {}),
      ...(usingLast ? { use_last: true } : { signature: signature as string }),
    };
    // The same request keeps its key, so a lost answer never makes a second sheet; a changed one gets a new key.
    const fingerprint = JSON.stringify(request);
    if (attempt.current === null || attempt.current.signature !== fingerprint) attempt.current = { signature: fingerprint, key: newIdempotencyKey() };

    setBusy(true);
    try {
      const answer = await createSheet(request, attempt.current.key);
      const id = answer.sheet?.id ?? answer.summary?.id ?? null;
      if (answer.sheet) client.setQueryData(sheetKey(answer.sheet.id), { data: answer.sheet, meta: {} });
      void invalidateForNotice(client, afterWriteKeys());
      void haptic('success');
      if (id !== null) replace(sheetRoute(id));
      else goBack();
    } catch (error) {
      const retryable = isApiError(error) && error.isRetryable();
      if (!retryable) attempt.current = null;
      const fields = isApiError(error) ? error.fields : {};
      const placed: FieldErrors = {};
      if (fields.period_start?.[0]) placed.period_start = fields.period_start[0];
      if (fields.signature?.[0]) placed.signature = fields.signature[0];
      if (fields.for_user?.[0]) placed.for_user = fields.for_user[0];
      if (Object.keys(placed).length > 0) {
        setErrors(placed);
        void haptic('error');
      } else {
        void haptic('error');
        toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
      }
    } finally {
      setBusy(false);
    }
  };

  // One at a time. The flag is set before anything is awaited, so a second tap while the drawing is still being read starts nothing:
  // it would ask for the same sheet twice.
  const submit = async () => {
    if (submitting.current) return;
    submitting.current = true;
    try {
      await startSheet();
    } finally {
      submitting.current = false;
    }
  };

  return body(
    <>
      {!online ? <OfflineBanner testID="attendance-new-offline-banner" status="offline" /> : null}

      <View style={{ gap: space.xs }}>
        <Text role="title2" tone="lagoon" accessibilityRole="header">
          {forStaff ? `Start a sheet for ${name}` : 'Start an attendance sheet'}
        </Text>
        <Text role="subhead" tone="muted">
          {forStaff
            ? `${forStaff.position ?? 'No designation'} · ${forStaff.department ?? ''}. The sheet is ${name}'s own: it shows in their list.`
            : 'Pick the period, then sign. Your signature goes into the box of every working day.'}
        </Text>
      </View>

      {canPick ? (
        <Section title="Whose sheet">
          <Card>
            <Row
              ref={staffRow}
              testID="attendance-new-for"
              icon="people"
              iconTone="sky"
              title="Staff member"
              value={forStaff ? forStaff.name : 'Myself'}
              onPress={() => setPicking(true)}
              accessibilityHint="Choose whose sheet to start"
            />
            {forStaff ? <Row testID="attendance-new-for-self" title="Start my own sheet instead" onPress={() => chooseStaff(null)} /> : null}
          </Card>
          {errors.for_user ? (
            <Text role="caption" tone="danger" accessibilityRole="alert" style={{ marginTop: space.xs }}>
              {errors.for_user}
            </Text>
          ) : null}
        </Section>
      ) : null}

      <Section title="1. Period" aside="21st to 20th">
        {form === undefined ? (
          query.isError ? (
            <ErrorState
              testID="attendance-new-error"
              title="Couldn't load the periods"
              error={query.error as ErrorLike}
              onRetry={() => void query.refetch()}
              retrying={query.isRefetching}
            />
          ) : (
            <SkeletonRow testID="attendance-new-skeleton" count={3} leading="circle" card />
          )
        ) : form.periods.length > 0 ? (
          <Card testID="attendance-new-periods" accessibilityRole="radiogroup" accessibilityLabel="Period">
            {form.periods.map((period) => {
              const on = period.key === selected;
              return (
                <Row
                  key={period.key}
                  testID={`attendance-new-period-${period.key}`}
                  title={period.label}
                  subtitle={periodCaption(period, form.current)}
                  trailing={<Icon name={on ? 'check-circle' : 'circle-dash'} size={22} />}
                  chevron={false}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    setChosen(period.key);
                    setErrors((current) => ({ ...current, period_start: undefined }));
                  }}
                />
              );
            })}
          </Card>
        ) : (
          <EmptyState
            testID="attendance-new-no-periods"
            icon="calcheck"
            tone="fill"
            title={`${forStaff ? `${name} already has` : 'You already have'} a sheet for every period you can start now`}
            message="A new period opens on the 21st."
          />
        )}
        {errors.period_start ? (
          <Text role="caption" tone="danger" accessibilityRole="alert" testID="attendance-new-period-error" style={{ marginTop: space.xs }}>
            {errors.period_start}
          </Text>
        ) : null}
      </Section>

      {form && form.periods.length > 0 ? (
        <Section title="2. Signature">
          <Card padded>
            <View style={{ gap: space.md }}>
              {forStaff && hasLast ? (
                <Text role="subhead" tone="muted" testID="attendance-new-has-signature">
                  {name} already has a signature. It is used for this sheet too.
                </Text>
              ) : forStaff ? (
                <Text role="subhead" tone="muted">
                  {name} has no signature yet. Draw it here. It is saved as their signature, so their later sheets use it too.
                </Text>
              ) : (
                <Text role="subhead" tone="muted">
                  Draw it with your finger. You can sign again later while the sheet is a draft.
                </Text>
              )}

              {!forStaff && hasLast ? (
                <CheckRow testID="attendance-new-use-last" label="Use my last signature" value={useLast} onChange={setUseLast} />
              ) : null}

              {!usingLast ? (
                <View style={{ gap: space.xs }}>
                  <SignaturePad
                    ref={pad}
                    accessibilityLabel={forStaff ? `Signature of ${name}` : 'Your signature'}
                    onChange={(url) => {
                      if (url !== null) setErrors((current) => ({ ...current, signature: undefined }));
                    }}
                    onDrawingChange={setDrawing}
                  />
                  {errors.signature ? (
                    <Text role="caption" tone="danger" accessibilityRole="alert" testID="attendance-new-signature-error">
                      {errors.signature}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          </Card>
        </Section>
      ) : null}

      {form && form.periods.length > 0 ? (
        <Button
          testID="attendance-new-submit"
          label="Start sheet"
          icon="check"
          block
          loading={busy}
          loadingLabel="Starting"
          onPress={() => void submit()}
        />
      ) : null}

      <StaffPicker
        visible={picking}
        onClose={() => setPicking(false)}
        title="Whose sheet?"
        subtitle="Active staff outside the departments that do not use sheets"
        selected={forStaff ? [forStaff] : []}
        search={async (query) => choices.filter((person) => matches(person, query)).slice(0, STAFF_LIMIT)}
        onPick={chooseStaff}
        opener={staffRow}
      />
    </>,
  );
}
