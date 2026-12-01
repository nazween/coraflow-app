import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';

import { isApiError } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import {
  ACTION_BAR_BOTTOM,
  Banner,
  EmptyState,
  ErrorState,
  FloatingActionBar,
  ForbiddenState,
  Icon,
  NavBar,
  OfflineBanner,
  Screen,
  Section,
  SkeletonRow,
  Text,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { redrawSignature, submitSheet, withdrawSheet } from '../../api';
import { afterWriteKeys, sheetKey } from '../../keys';
import {
  FIX_ENTRIES_MESSAGE,
  STILL_SAVING_MESSAGE,
  NOT_DRAFT_MESSAGE,
  clearSheetLock,
  queueSheetChanges,
  settleSheetEdits,
  useBindAttendanceClient,
  type SaveState,
} from '../../outbox';
import { MESSAGE_SIGNATURE_REQUIRED, type Sheet, type TimeKey, type UsualTimeKey, type WriteAnswer } from '../../schemas';
import { DayEditorSheet } from '../components/DayEditorSheet';
import { ContentScroll } from '../components/ContentScroll';
import { ShareCard } from '../components/ShareCard';
import { SheetHeader } from '../components/SheetHeader';
import { DaysCard, ReturnNote, TrailCard } from '../components/SheetView';
import { SignatureCard } from '../components/SignatureCard';
import { UsualTimesCard } from '../components/UsualTimesCard';
import { diffSheets } from '../diff';
import { copyUsualToWorkDays, setDayOt, setDayTime, setDayType, setUsual } from '../edit';
import { WENT_STRAIGHT_TO_HR_OTHER, WENT_STRAIGHT_TO_HR_OWN, isOwnSheet, wentStraightToHr } from '../format';
import { HUB_ROUTE, isForbiddenError, isNotFoundError, useFlushOnLeave, useGoBack, useSheetQuery, useSheetView } from '../hooks';

const OFFLINE: ErrorLike = { code: 'network' };
/** The bar's own height at the standard text size; it grows with a larger text size, and the scroll room grows with it. */
const ACTION_BAR_HEIGHT = 70;

export const NOT_DRAFT_TITLE = NOT_DRAFT_MESSAGE;
export const SUBMIT_HR_MESSAGE = 'Submitted. Your sheet went straight to HR.';
/** Why Share waits: the file is made from the saved sheet, as the website's "Save your changes first" says. */
export const SHARE_WAITS_FOR_SAVE = 'Your changes are still being saved. The file is made from the saved sheet.';
export const SHARE_WAITS_FOR_FIX = `${FIX_ENTRIES_MESSAGE} The file is made from the saved sheet.`;

export interface SheetScreenProps {
  /** The sheet id from the route, or null when the route's parameter is not a number. */
  id: number | null;
}

/** The server's complaints about one day, by the short field name: `days.2026-11-21.shift1_in` becomes `shift1_in`. */
export function dayErrors(errors: Readonly<Record<string, string>>, date: string): Record<string, string> {
  const own: Record<string, string> = {};
  const prefix = `days.${date}`;
  for (const [field, message] of Object.entries(errors)) {
    if (field === prefix) own.day = message;
    else if (field.startsWith(`${prefix}.`)) own[field.slice(prefix.length + 1)] = message;
  }
  return own;
}

function problemsByDay(errors: Readonly<Record<string, string>>): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const [field, message] of Object.entries(errors)) {
    const match = /^days\.(\d{4}-\d{2}-\d{2})(\.|$)/.exec(field);
    if (match && problems[match[1]] === undefined) problems[match[1]] = message;
  }
  return problems;
}

const SAVE_WORDS: Record<SaveState, { icon: 'check-circle' | 'refresh' | 'cloud-off' | 'alert'; text: string }> = {
  saved: { icon: 'check-circle', text: 'All changes saved' },
  saving: { icon: 'refresh', text: 'Saving…' },
  waiting: { icon: 'cloud-off', text: 'Saved on this phone. It sends when you are back online.' },
  errors: { icon: 'alert', text: 'Some entries need fixing. They are marked below.' },
};

/**
 * One sheet (ATT-03 to ATT-07, ATT-11, ATT-12). A draft the person may fill is editable: the usual times, and one compact row per day
 * that opens an editor for the day's type and eight times. Every edit shows at once and is saved by the outbox a second later; the
 * server's sheet wins when it answers. Signing again, submitting and withdrawing need the server's latest word, so they are online only
 * and ask first. A sheet nobody may change is the plain read-only page.
 */
export function SheetScreen({ id }: SheetScreenProps) {
  const client = useBindAttendanceClient();
  const { space } = useTheme();
  const { fontScale } = useWindowDimensions();
  const goBack = useGoBack(HUB_ROUTE);
  const online = useIsOnline();
  const me = useMe();
  const access = useCan('attendance.access');
  const query = useSheetQuery(access ? id : null);
  const { sheet, base, draft, saveState } = useSheetView(id, query.data);
  const { pending } = useOutbox('attendance');
  const [drawing, setDrawing] = useState(false);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [signatureVersion, setSignatureVersion] = useState(0);
  const [busy, setBusy] = useState<'submit' | 'withdraw' | null>(null);
  const [wentToHr, setWentToHr] = useState(false);
  const busyRef = useRef(false);
  // The view of every day row, and the one whose editor is open: when the editor closes, screen reader focus goes back to that row.
  const dayRows = useRef(new Map<string, View | null>()).current;
  const dayOpener = useRef<unknown>(null);
  const rememberRow = (date: string, node: View | null) => {
    if (node) dayRows.set(date, node);
    else dayRows.delete(date);
  };
  const openDay = (date: string) => {
    dayOpener.current = dayRows.get(date) ?? null;
    setEditingDate(date);
  };

  useFlushOnLeave(id);
  // The "no longer a draft" notice belongs to this visit.
  useEffect(
    () => () => {
      if (id !== null) clearSheetLock(id);
    },
    [id],
  );

  const problems = useMemo(() => problemsByDay(draft.errors), [draft.errors]);
  // A sheet the server said is no longer a draft is read only at once, even before (or without) the sheet being read again.
  const editable = sheet !== undefined && sheet.can.fill && sheet.status === 'draft' && !draft.locked;
  const editingRow = editingDate && sheet ? (sheet.rows.find((row) => row.date === editingDate) ?? null) : null;

  // A day editor that was open when the sheet stopped being editable is closed for good, so it does not open again by itself if the
  // sheet becomes a draft again during the same visit.
  // (State adjusted while rendering, as React recommends over an effect.)
  const [wasEditable, setWasEditable] = useState(editable);
  if (wasEditable !== editable) {
    setWasEditable(editable);
    if (!editable) setEditingDate(null);
  }

  // The lock lets go once a reading of the sheet that arrived after it says the sheet is a draft the person may fill again (it was
  // withdrawn somewhere else). The reading the refusal itself asked for says it is not, so it stays until then.
  const lockedAt = useRef<number | null>(null);
  const baseFillable = base !== undefined && base.can.fill && base.status === 'draft';
  useEffect(() => {
    if (!draft.locked) {
      lockedAt.current = null;
      return;
    }
    if (lockedAt.current === null) {
      lockedAt.current = Date.now();
      return;
    }
    if (id !== null && baseFillable && query.dataUpdatedAt > lockedAt.current) clearSheetLock(id);
  }, [draft.locked, baseFillable, query.dataUpdatedAt, id]);

  const nav = <NavBar testID="attendance-sheet-nav" title="Attendance sheet" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;
  const frame = (content: React.ReactNode) => (
    <Screen testID="attendance-sheet-screen" navBar={nav}>
      <View style={{ paddingHorizontal: space.gutter }}>{content}</View>
    </Screen>
  );

  if (!access) return frame(<ForbiddenState testID="attendance-sheet-forbidden" />);
  if (id === null) {
    return frame(<EmptyState testID="attendance-sheet-missing" icon="calcheck" tone="fill" title="We couldn't find that sheet" message="It may have been removed." />);
  }
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="attendance-sheet-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) {
    return frame(<EmptyState testID="attendance-sheet-missing" icon="calcheck" tone="fill" title="We couldn't find that sheet" message="It may have been removed." />);
  }
  if (sheet === undefined || base === undefined) {
    if (query.isError) {
      return frame(
        <ErrorState
          testID="attendance-sheet-error"
          title="Couldn't load the sheet"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />,
      );
    }
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <ErrorState testID="attendance-sheet-offline" title="Couldn't load the sheet" error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />,
      );
    }
    return frame(<SkeletonRow testID="attendance-sheet-skeleton" count={4} leading="circle" card />);
  }

  const ownerIsHod = me?.user.role === 'HOD' && sheet.can.edit;
  const showBar = sheet.can.submit || sheet.can.withdraw;

  /** The server's sheet goes into the cache at once, and the lists and counts that depend on it are read again. */
  const take = (answer: WriteAnswer) => {
    if (answer.sheet) client.setQueryData(sheetKey(sheet.id), { data: answer.sheet, meta: {} });
    void invalidateForNotice(client, afterWriteKeys(sheet.id));
  };

  const fail = (error: unknown) => {
    void haptic('error');
    toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    // "Already handled" and "not a draft" mean the sheet moved on: show it as it is now.
    if (isApiError(error) && error.status === 409) void invalidateForNotice(client, [sheetKey(sheet.id)]);
  };

  const apply = (make: (current: Sheet) => Sheet) => {
    if (!editable) return;
    const next = make(sheet);
    if (next === sheet) return;
    queueSheetChanges(sheet.id, diffSheets(sheet, next));
  };

  const copyUsual = async () => {
    const { changed } = copyUsualToWorkDays(sheet);
    if (changed === 0) {
      toast({ message: 'Your working days already have your usual times.', tone: 'info' });
      return;
    }
    const ok = await confirm({
      title: 'Copy your usual times?',
      message: `${changed} working ${changed === 1 ? 'day gets' : 'days get'} your usual times. Overtime stays as it is.`,
      confirmLabel: 'Copy',
    });
    if (ok) apply((current) => copyUsualToWorkDays(current).sheet);
  };

  const redraw = async (signature: string): Promise<string | null> => {
    try {
      take(await redrawSignature(sheet.id, signature));
      setSignatureVersion((version) => version + 1);
      return null;
    } catch (error) {
      if (isApiError(error) && error.status === 409) void invalidateForNotice(client, [sheetKey(sheet.id)]);
      if (isApiError(error) && error.fields.signature?.[0]) return error.fields.signature[0];
      return errorSentence(error as ErrorLike) || MESSAGE_SIGNATURE_REQUIRED;
    }
  };

  const submit = async () => {
    if (busyRef.current || !sheet.can.submit) return;
    if (!requireOnline(() => undefined, { toast })) return;
    // Submitting uses the saved sheet, so what was typed has to reach the server first.
    const settled = await settleSheetEdits(sheet.id);
    if (settled === 'errors') {
      toast({ message: FIX_ENTRIES_MESSAGE, tone: 'danger' });
      return;
    }
    if (settled === 'unsaved') {
      toast({ message: STILL_SAVING_MESSAGE, tone: 'info' });
      return;
    }
    const message = !sheet.period_ended
      ? "This sheet covers days that haven't happened yet. Submit anyway?"
      : ownerIsHod
        ? 'Your signature also fills the HOD box, and the sheet goes straight to HR. Submit?'
        : 'Send this sheet to your HOD?';
    if (!(await confirm({ title: ownerIsHod ? 'Submit to HR?' : 'Submit to your HOD?', message, confirmLabel: 'Submit' }))) return;
    busyRef.current = true;
    setBusy('submit');
    try {
      const answer = await submitSheet(sheet.id);
      take(answer);
      void haptic('success');
      const straight = answer.sheet ? wentStraightToHr(answer.sheet) : ownerIsHod;
      setWentToHr(straight);
      toast({ message: straight ? SUBMIT_HR_MESSAGE : 'Submitted to your HOD', tone: 'success' });
    } catch (error) {
      fail(error);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const withdraw = async () => {
    if (busyRef.current || !sheet.can.withdraw) return;
    if (!requireOnline(() => undefined, { toast })) return;
    const ok = await confirm({
      title: 'Withdraw this sheet?',
      message: 'Withdraw this sheet from your HOD? It becomes a draft you can change.',
      confirmLabel: 'Withdraw',
      cancelLabel: 'Keep it',
    });
    if (!ok) return;
    busyRef.current = true;
    setBusy('withdraw');
    try {
      take(await withdrawSheet(sheet.id));
      clearSheetLock(sheet.id);
      setWentToHr(false);
      toast({ message: 'Withdrawn. The sheet is a draft again.', tone: 'success' });
    } catch (error) {
      fail(error);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const words = SAVE_WORDS[saveState];
  // The export is made from the saved sheet: while an edit is not on the server yet, Share waits and says why.
  const shareBlocked = editable && saveState !== 'saved' ? (saveState === 'errors' ? SHARE_WAITS_FOR_FIX : SHARE_WAITS_FOR_SAVE) : null;
  const fillingForOther = sheet.can.fill && !sheet.can.edit;
  const straightToHr = wentToHr || wentStraightToHr(sheet);

  return (
    <Screen
      testID="attendance-sheet-screen"
      scroll="list"
      navBar={nav}
      bottomInset={showBar ? ACTION_BAR_BOTTOM + Math.round(ACTION_BAR_HEIGHT * Math.max(1, fontScale)) + space.lg : 0}
    >
      <ContentScroll
        testID="attendance-sheet-scroll"
        scrollEnabled={!drawing}
        gap={space.lg}
        bottomPadding={space.xxl}
        onRefresh={() => void query.refetch()}
        refreshing={query.isRefetching}
      >
        {!online ? <OfflineBanner testID="attendance-sheet-offline-banner" status="offline" pendingCount={pending} /> : null}

        {draft.locked ? (
          <Banner
            testID="attendance-sheet-locked"
            tone="warn"
            title={NOT_DRAFT_TITLE}
            message="It was sent or signed somewhere else, so your last changes were not saved. It is shown as it is now."
          />
        ) : null}

        <SheetHeader sheet={sheet} />

        {straightToHr ? (
          <Banner
            testID="attendance-sheet-to-hr"
            tone="ok"
            title="Went straight to HR"
            message={isOwnSheet(sheet, me?.user) ? WENT_STRAIGHT_TO_HR_OWN : WENT_STRAIGHT_TO_HR_OTHER}
          />
        ) : null}

        <ReturnNote sheet={sheet} />

        {fillingForOther ? (
          <Banner
            testID="attendance-sheet-for-other"
            tone="warn"
            icon="info"
            title={`You are filling this in for ${sheet.name || sheet.owner?.name || 'this person'}`}
            message="It is in their own list too. They submit it to their HOD, or you share it to print."
          />
        ) : null}

        <SignatureCard sheet={sheet} version={signatureVersion} onDrawingChange={setDrawing} onRedraw={sheet.can.edit ? redraw : undefined} />

        {sheet.can.export || sheet.can.edit ? <ShareCard sheet={sheet} blocked={shareBlocked} /> : null}

        <Section title="Duty time">
          <UsualTimesCard
            usual={sheet.usual}
            editable={editable}
            errors={draft.errors}
            onTime={(key: UsualTimeKey, value) => apply((current) => setUsual(current, { [key]: value }))}
            onWeeklyOff={(days) => apply((current) => setUsual(current, { weekly_off_days: days }))}
            onCopy={editable ? () => void copyUsual() : undefined}
          />
        </Section>

        <Section title="Days" aside={editable ? 'Tap a day to change it' : undefined}>
          {editable ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.sm }} testID="attendance-save-state" accessible accessibilityLiveRegion="polite" accessibilityLabel={words.text}>
              <Icon name={words.icon} size={16} />
              <Text role="caption" tone={saveState === 'errors' ? 'danger' : 'muted'}>
                {words.text}
              </Text>
            </View>
          ) : null}
          <DaysCard sheet={sheet} problems={problems} onOpenDay={editable ? openDay : undefined} rowRef={rememberRow} />
        </Section>

        {sheet.trail ? (
          <Section title="Who did what">
            <TrailCard trail={sheet.trail} />
          </Section>
        ) : null}
      </ContentScroll>

      {showBar ? (
        <FloatingActionBar
          testID="attendance-sheet-bar"
          primary={
            sheet.can.submit
              ? {
                  label: ownerIsHod ? 'Submit to HR' : 'Submit to my HOD',
                  icon: 'check',
                  onPress: () => void submit(),
                  loading: busy === 'submit',
                  loadingLabel: 'Submitting',
                  disabled: busy !== null,
                }
              : {
                  label: 'Withdraw',
                  variant: 'secondary',
                  icon: 'undo',
                  onPress: () => void withdraw(),
                  loading: busy === 'withdraw',
                  loadingLabel: 'Withdrawing',
                  disabled: busy !== null,
                }
          }
        />
      ) : null}

      <DayEditorSheet
        visible={editable && editingDate !== null}
        row={editingRow}
        dayTypes={sheet.day_types}
        errors={editingDate ? dayErrors(draft.errors, editingDate) : {}}
        onClose={() => setEditingDate(null)}
        onType={(type) => editingDate && apply((current) => setDayType(current, editingDate, type))}
        onTime={(key: TimeKey, value) => editingDate && apply((current) => setDayTime(current, editingDate, key, value))}
        onOt={(hours) => editingDate && apply((current) => setDayOt(current, editingDate, hours))}
        opener={dayOpener}
      />
    </Screen>
  );
}
