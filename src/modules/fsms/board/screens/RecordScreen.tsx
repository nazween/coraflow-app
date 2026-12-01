import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { todayYmd } from '@/features/datetime';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  IconCircle,
  NavBar,
  OfflineBanner,
  Pill,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  confirm,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { deleteEntry, rejectRecord, reopenRecord, submitRecord, verifyRecord } from '../../api';
import { afterWriteKeys } from '../../keys';
import { dismissRefused, linesOfTile, queuedLines, refusalFor, useBindFsmsClient, useRefusals, type QueuedLine } from '../../outbox';
import type { FsmsEntry, FsmsTile } from '../../schemas';
import { EntryFormSheet, type EntryTarget } from '../components/EntryFormSheet';
import { EntryLine } from '../components/EntryLine';
import { QueuedLineRow } from '../components/QueuedLine';
import { ReasonSheet } from '../components/ReasonSheet';
import { StateFrame } from '../components/StateFrame';
import { periodLabel, wallText } from '../dates';
import { openSlotOf } from '../format';
import { isForbiddenError, isNotFoundError, useBoard, useFsmsBootstrap, useGoBack, useRecord } from '../hooks';
import { historyLook, isLocked, recordLook } from '../status';

export const MISSING_TITLE = "We couldn't find that record";
export const MISSING_MESSAGE = 'It may have been removed.';
export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The record shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this record isn't saved on this phone yet. It shows when you are back online.";
export const GENERIC_REFUSAL = 'Something went wrong. Try again.';

/** What the reason sheet is asking about. */
type Asking = { kind: 'delete'; entry: FsmsEntry } | { kind: 'reject' } | { kind: 'reopen' };

const ASKING: Record<Asking['kind'], { title: string; subtitle: string; prompt: string; confirmLabel: string; destructive: boolean }> = {
  delete: {
    title: 'Delete this line',
    subtitle: 'The line is kept in the history with your reason.',
    prompt: 'Why is it being deleted?',
    confirmLabel: 'Delete entry',
    destructive: true,
  },
  reject: {
    title: 'Send this record back',
    subtitle: 'The cooks see your reason and can correct it.',
    prompt: 'What needs correcting?',
    confirmLabel: 'Send back',
    destructive: true,
  },
  reopen: {
    title: 'Reopen this record',
    subtitle: 'It becomes open again and its cooks can change lines.',
    prompt: 'Why is it being reopened?',
    confirmLabel: 'Reopen',
    destructive: false,
  },
};

/** The sentence of a failed call: the server's own, as it came. */
export function refusalText(error: unknown): string {
  const message = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : null;
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : GENERIC_REFUSAL;
}

export interface RecordScreenProps {
  /** The record id from the route, or null when the route's parameter is not a number. */
  id: number | null;
}

/**
 * One record (FSMS-05 to FSMS-09): its status, its lines and its history, and what the person may do with it.
 *
 *  - Add a line and Change need the person to fill this form in at this outlet and the record not to be locked. The tile they act
 *    on is found on the board of the record's outlet and day (the record names its outlet; the board names the tile).
 *  - A line saved from here goes through the outbox like one saved on the board, and is shown under Lines until the server has it:
 *    "Waiting to send" (the connection banner counts it too), or the server's sentence with Fix and send again and Dismiss, which
 *    asks first. So a person who sees the row need not enter the same line twice.
 *  - Delete entry (an FSMS admin, or the author of the line), Submit, Verify (`fsms.verify`), Send back with a reason, Reopen with a
 *    reason (`fsms.admin`) each ask first (`confirm()`) and are online only: offline they say "Needs a connection". The server's
 *    refusal sentence is shown as it comes, on the screen.
 */
export function RecordScreen({ id }: RecordScreenProps) {
  const { space } = useTheme();
  const client = useBindFsmsClient();
  const goBack = useGoBack();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const access = useCan('fsms.access');
  const mayVerify = useCan('fsms.verify');
  const mayAdmin = useCan('fsms.admin');
  const mayEnter = useCan('fsms.enter');
  const bootstrap = useFsmsBootstrap();
  const fsms = bootstrap.data?.data ?? null;
  const query = useRecord(access ? id : null);
  const data = query.data?.data ?? null;
  const record = data?.record ?? null;

  const outletId = useMemo(() => fsms?.outlets.find((outlet) => outlet.name === record?.outlet)?.id ?? null, [fsms, record?.outlet]);
  const board = useBoard(outletId, record?.date ?? '');
  const tile: FsmsTile | null = board.data?.data.tiles.find((candidate) => candidate.record?.id === id) ?? null;

  // The lines of this record that are still on the phone: saved here or on the board's tile for this record.
  const outbox = useOutbox('fsms');
  const lines = useMemo(() => queuedLines(outbox.entries), [outbox.entries]);
  useRefusals(lines);
  const queued = useMemo(() => (tile ? linesOfTile(lines, tile, outletId) : []), [lines, tile, outletId]);
  const waiting = lines.filter((line) => line.waiting).length;

  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [editing, setEditing] = useState<EntryTarget | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const frame = (content: React.ReactNode, testID = 'fsms-record-state') => (
    <StateFrame title="Record" onBack={goBack} testID={testID}>
      {content}
    </StateFrame>
  );

  if (!access) return frame(<ForbiddenState testID="fsms-record-forbidden" />);
  if (id === null) return frame(<EmptyState testID="fsms-record-missing" icon="clip" title={MISSING_TITLE} message={MISSING_MESSAGE} />);
  // A 403 or a 404 is final even when a copy of the record is cached: a copy with its buttons must not be shown as if it were live.
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="fsms-record-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) {
    return frame(<EmptyState testID="fsms-record-missing" icon="clip" title={MISSING_TITLE} message={MISSING_MESSAGE} />);
  }
  if (!data || !record) {
    if (query.isError) {
      return frame(
        <ErrorState
          testID="fsms-record-error"
          error={query.error as ErrorLike}
          title="Couldn't load the record"
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />,
      );
    }
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="fsms-record-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />,
      );
    }
    return frame(<SkeletonRow testID="fsms-record-skeleton" count={3} leading="circle" card />);
  }

  const form = fsms?.forms[record.form] ?? null;
  const locked = isLocked(record.status);
  const look = recordLook(record.status);
  const title = record.unit ?? (record.service ? `${fsms?.services[record.service] ?? record.service} · ${form?.short ?? record.form}` : (form?.short ?? record.form));
  const cadence = form?.cadence ?? 'day';
  const canFill = !locked && mayEnter && form !== null && tile !== null && tile.can_enter && (fsms?.me.forms.includes(record.form) ?? false);
  const hasLines = data.entries.length > 0;

  // The server's own rules, read from the answer, and the person's capabilities: both must agree.
  const showSubmit = (record.status === 'open' || record.status === 'rejected') && data.can_submit && hasLines;
  const showVerify = (record.status === 'open' || record.status === 'submitted') && data.can_verify && mayVerify && hasLines;
  const showReject = record.status === 'submitted' && data.can_verify && mayVerify;
  const showReopen = locked && data.can_reopen && mayAdmin;
  const mayDelete = (entry: FsmsEntry) => !locked && (mayAdmin || (fsms !== null && entry.by_id === fsms.me.id));

  const act = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setRefusal(null);
    try {
      await run();
      haptic('success');
      await invalidateForNotice(client, afterWriteKeys());
    } catch (error) {
      haptic('error');
      setRefusal(refusalText(error));
    } finally {
      setBusy(false);
    }
  };
  const onlineOnly = (run: () => Promise<unknown>) => requireOnline(() => void act(run), { toast });

  const submit = async () => {
    const yes = await confirm({
      title: 'Submit for verification?',
      message: 'The record is locked until it is verified or sent back.',
      confirmLabel: 'Yes, submit',
      cancelLabel: 'Not yet',
    });
    if (yes) onlineOnly(() => submitRecord(record.id));
  };
  const verify = async () => {
    const yes = await confirm({
      title: 'Verify this record?',
      message: 'It is locked as verified, with your name.',
      confirmLabel: 'Yes, verify',
      cancelLabel: 'Not yet',
    });
    if (yes) onlineOnly(() => verifyRecord(record.id));
  };
  const ask = async (next: Asking) => {
    const words = {
      delete: { title: 'Delete this line?', message: 'The line goes. The history keeps its values and your reason.', confirmLabel: 'Yes, delete it' },
      reject: { title: 'Send this record back?', message: 'The cooks can correct it and submit it again.', confirmLabel: 'Yes, send it back' },
      reopen: { title: 'Reopen this record?', message: 'It becomes open again, and the verification is removed.', confirmLabel: 'Yes, reopen it' },
    }[next.kind];
    const yes = await confirm({ ...words, cancelLabel: 'Not yet', destructive: next.kind !== 'reopen' });
    if (yes) setAsking(next);
  };
  const sendReason = (reason: string) => {
    const current = asking;
    if (!current) return;
    // Offline the sheet stays open with the reason in it: "Needs a connection", and the person can send it when back online.
    if (!requireOnline(() => undefined, { toast })) return;
    setAsking(null);
    if (current.kind === 'delete') onlineOnly(() => deleteEntry(current.entry.id, reason));
    else if (current.kind === 'reject') onlineOnly(() => rejectRecord(record.id, reason));
    else onlineOnly(() => reopenRecord(record.id, reason));
  };

  const edit = (entry: FsmsEntry | null) => {
    if (!form || !tile) return;
    const target: EntryTarget = { tile, form, entry, slot: entry ? null : openSlotOf(tile) };
    setEditing(target);
    setFormOpen(true);
  };

  // "Fix and send again": the form opens with the values the server refused.
  const fix = (line: QueuedLine) => {
    if (!form || !tile) return;
    setEditing({ tile, form, retry: line });
    setFormOpen(true);
  };

  const words = asking ? ASKING[asking.kind] : null;

  return (
    <Screen
      testID="fsms-record-screen"
      onRefresh={() => query.refetch()}
      navBar={
        <NavBar
          testID="fsms-record-nav"
          title="Record"
          largeTitle
          subtitle={form ? `${form.ref} · ${periodLabel(cadence, record.date)}` : periodLabel(cadence, record.date)}
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
        />
      }
    >
      <Group>
        <View style={{ gap: space.md }}>
          {!online || waiting > 0 ? <OfflineBanner testID="fsms-record-offline-banner" status={online ? 'online' : 'offline'} pendingCount={waiting} /> : null}
          <Card padded>
            <View style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <IconCircle icon={look.icon} tone="sky" />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text role="callout" tone="lagoon" testID="fsms-record-title">
                    {title}
                  </Text>
                  <Text role="caption" tone="muted">
                    {[form?.label, record.outlet].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </View>
              <View style={{ alignSelf: 'flex-start' }}>
                <Pill testID="fsms-record-status" label={look.label} icon={look.icon} tone={look.tone} />
              </View>
              {record.verified_by ? (
                <Text role="subhead" tone="muted" testID="fsms-record-verified">
                  {`Verified by ${record.verified_by}${record.verified_at ? `, ${wallText(record.verified_at)}` : ''}`}
                </Text>
              ) : null}
              {record.submitted_by && record.status === 'submitted' ? (
                <Text role="subhead" tone="muted">{`Submitted by ${record.submitted_by}`}</Text>
              ) : null}
            </View>
          </Card>
          {record.status === 'rejected' && record.reject_reason ? (
            <Banner testID="fsms-record-rejected" tone="warn" icon="undo" title="Sent back" message={record.reject_reason} />
          ) : null}
          {refusal ? <Banner testID="fsms-record-refusal" tone="danger" icon="alert" title={refusal} /> : null}
        </View>
      </Group>

      <Group>
        <Section title="Lines" aside={hasLines ? `${data.entries.length}` : undefined}>
          {hasLines ? (
            <Card testID="fsms-record-lines">
              {data.entries.map((entry) => (
                <EntryLine
                  key={entry.id}
                  entry={entry}
                  recordDate={record.date}
                  onChange={canFill ? (line) => edit(line) : undefined}
                  onDelete={mayDelete(entry) ? (line) => void ask({ kind: 'delete', entry: line }) : undefined}
                />
              ))}
            </Card>
          ) : queued.length === 0 ? (
            <Text role="subhead" tone="muted" testID="fsms-record-no-lines">
              Nothing recorded yet.
            </Text>
          ) : null}
          {queued.length > 0 && form && tile ? (
            // What is still on the phone, under the lines the server has, so a line just saved is seen to be on its way.
            <Card testID="fsms-record-queued" style={hasLines ? { marginTop: space.md } : undefined}>
              {queued.map((line) => (
                <QueuedLineRow
                  key={line.entry.id}
                  line={line}
                  form={form}
                  tile={tile}
                  staff={board.data?.data.staff ?? []}
                  refusal={refusalFor}
                  onFix={canFill ? fix : undefined}
                  onDismiss={(refused) => void dismissRefused(refused.entry.id)}
                />
              ))}
            </Card>
          ) : null}
          {canFill ? (
            <Button
              testID="fsms-record-add"
              label="Add a line"
              icon="plus"
              variant="secondary"
              block
              onPress={() => edit(null)}
              style={{ marginTop: space.md }}
            />
          ) : null}
        </Section>
      </Group>

      {showSubmit || showVerify || showReject || showReopen ? (
        <Group>
          <Section title="Actions">
            <Card testID="fsms-record-actions">
              {showSubmit ? (
                <Row testID="fsms-record-submit" icon="arrow-r" iconTone="sky" title="Submit for verification" disabled={busy} onPress={() => void submit()} />
              ) : null}
              {showVerify ? (
                <Row testID="fsms-record-verify" icon="shield" iconTone="teal" title="Verify" disabled={busy} onPress={() => void verify()} />
              ) : null}
              {showReject ? (
                <Row testID="fsms-record-reject" icon="undo" iconTone="sand" title="Send back" disabled={busy} onPress={() => void ask({ kind: 'reject' })} />
              ) : null}
              {showReopen ? (
                <Row testID="fsms-record-reopen" icon="undo" iconTone="fill" title="Reopen" disabled={busy} onPress={() => void ask({ kind: 'reopen' })} />
              ) : null}
            </Card>
          </Section>
        </Group>
      ) : null}

      {data.history.length > 0 ? (
        <Group footer="History cannot be edited. A change keeps the old value beside the new one.">
          <Section title="History">
            <Card testID="fsms-record-history">
              {data.history.map((item, index) => {
                const step = historyLook(item.action);
                return (
                  <Row
                    key={`${item.action}-${item.entry_id ?? 'record'}-${index}`}
                    testID={`fsms-history-${index}`}
                    icon={step.icon}
                    iconTone="fill"
                    title={step.label}
                    subtitle={[`${item.at} · ${item.by}`, ...item.lines].join('\n')}
                    chevron={false}
                  />
                );
              })}
            </Card>
          </Section>
        </Group>
      ) : null}

      <ReasonSheet
        visible={asking !== null}
        onClose={() => setAsking(null)}
        title={words?.title ?? 'Reason'}
        subtitle={words?.subtitle}
        prompt={words?.prompt ?? 'Why?'}
        confirmLabel={words?.confirmLabel ?? 'Continue'}
        destructive={words?.destructive}
        busy={busy}
        onSubmit={sendReason}
      />

      <EntryFormSheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        target={editing}
        outletId={outletId ?? 0}
        date={record.date}
        // The phone's own day: the cached board's `today` can be yesterday's until its refetch lands.
        today={todayYmd()}
        staff={board.data?.data.staff ?? []}
        checklist={board.data?.data.checklist ?? []}
        canSave={canFill}
      />
    </Screen>
  );
}
