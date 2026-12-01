/**
 * One session (`/m/audit/training/session/[id]`): who attended, and Save through `save_attendance`.
 * One POST per person, and only for a person whose row would change: a new person who is checked, a saved row whose
 * attended mark was flipped (unchecked is saved as absent), and an attended row whose score or certified-until a shared
 * value replaces. Untouched rows are never sent, so a stale screen cannot overwrite somebody else's change, and a long
 * list stays under the request limit. Score and certified-until are sent again so a blank shared field does not clear them.
 * The attendance list holds staff names with scores and certificate dates, so it is never written to disk (`persist: false`).
 * Needs `audit.training` to change anything. Anyone with `audit.access` can look.
 */
import React, { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';

import { DateField } from '@/features/opskit';
import { useIsOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import { Button, Card, CheckRow, Field, FloatingActionBar, ForbiddenState, GlassButton, Group, NavBar, Pill, Row, Screen, Text, errorSentence, toast, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { AuditPersonPicker, type AuditPerson } from '../../core/pickers';
import { isForbiddenError, useGoBack } from '../../core/hooks';
import { auditDateTime } from '../../dates';
import { auditKeys } from '../../keys';
import { fetchAttendance, fetchSessions, saveAttendance } from '../api';
import { SessionFormSheet } from '../components/SessionFormSheet';
import { Loaded, OfflineNote } from '../components/parts';
import { sessionStatusPill, sessionTitle } from '../format';
import { NO_ACCESS_MESSAGE, OFFLINE, refreshManage, useKeptKey, useManageAccess, useOnlineWrite } from '../hooks';
import { TRAINING_ROUTE } from '../routes';
import { attendancePayload, type Attendance, type AttendanceSave, type Session } from '../schemas';

/** What the server holds for one person on this session. */
interface SavedMark {
  attended: boolean;
  score: number | null;
  certifiedUntil: string | null;
}

interface Mark {
  userId: number;
  name: string;
  attended: boolean;
  /** The server's row, or null for a person added on this screen and not saved yet. */
  original: SavedMark | null;
}

function savedFrom(row: Attendance): SavedMark {
  return { attended: row.status === 'attended', score: row.score, certifiedUntil: row.certified_until };
}

function marksFrom(rows: readonly Attendance[]): Mark[] {
  return rows.map((row) => ({ userId: row.user_id, name: row.user_name ?? `Person ${row.user_id}`, attended: row.status === 'attended', original: savedFrom(row) }));
}

/**
 * Fresh server rows while there are unsaved changes: a row the person has not flipped takes the server's state, a flipped
 * row keeps the person's choice against the new original, and people added here who are not on the server yet stay.
 */
function mergeMarks(current: readonly Mark[], rows: readonly Attendance[]): Mark[] {
  const byUser = new Map(current.map((mark) => [mark.userId, mark]));
  const merged = rows.map((row): Mark => {
    const fresh = savedFrom(row);
    const mine = byUser.get(row.user_id);
    const flipped = mine !== undefined && (mine.original === null ? mine.attended : mine.attended !== mine.original.attended);
    return { userId: row.user_id, name: row.user_name ?? mine?.name ?? `Person ${row.user_id}`, attended: flipped && mine ? mine.attended : fresh.attended, original: fresh };
  });
  const onServer = new Set(rows.map((row) => row.user_id));
  return [...merged, ...current.filter((mark) => !onServer.has(mark.userId) && mark.original === null)];
}

/** The rows Save sends: only those that would change on the server. A shared score or date applies to attended rows. */
function attendanceChanges(sessionId: number, marks: readonly Mark[], sharedScore: number | null, sharedUntil: string | null): AttendanceSave[] {
  const plan: AttendanceSave[] = [];
  for (const mark of marks) {
    const before = mark.original;
    if (before === null && !mark.attended) continue;
    const score = mark.attended && sharedScore !== null ? sharedScore : (before?.score ?? null);
    const certifiedUntil = mark.attended && sharedUntil !== null ? sharedUntil : (before?.certifiedUntil ?? null);
    if (before !== null && before.attended === mark.attended && before.score === score && before.certifiedUntil === certifiedUntil) continue;
    plan.push({ sessionId, userId: mark.userId, status: mark.attended ? 'attended' : 'absent', score, certifiedUntil });
  }
  return plan;
}

function fieldMessage(error: unknown, name: string): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const fields = (error as { fields?: Record<string, unknown> }).fields;
  const value = fields?.[name];
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (Array.isArray(value)) {
    const line = value.find((item) => typeof item === 'string' && item.trim() !== '');
    return typeof line === 'string' ? line.trim() : null;
  }
  return null;
}

export function SessionScreen({ id }: { id: number }) {
  const access = useManageAccess();
  const goBack = useGoBack(TRAINING_ROUTE);
  const client = useQueryClient();
  const online = useIsOnline();
  const onlineWrite = useOnlineWrite();
  const { keyFor, forget } = useKeptKey();
  const editRef = useRef<View>(null);
  const addRef = useRef<View>(null);
  const [dirty, setDirty] = useState(false);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [source, setSource] = useState<readonly Attendance[] | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  const [scoreText, setScoreText] = useState('');
  const [until, setUntil] = useState('');
  const [scoreError, setScoreError] = useState<string | undefined>();
  const [untilError, setUntilError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const sessions = useApiQuery<Session[], AuditMeta, Session[]>(auditKeys.training('sessions'), ({ signal }) => fetchSessions(signal), {
    select: (page) => page.data,
    enabled: access.access && id >= 1,
  });
  const attendance = useApiQuery<Attendance[], AuditMeta, Attendance[]>(auditKeys.training('attendance', { session_id: id }), ({ signal }) => fetchAttendance(id, signal), {
    select: (page) => page.data,
    enabled: access.access && id >= 1,
    persist: false,
  });

  if (attendance.data !== source) {
    setSource(attendance.data);
    if (attendance.data) setMarks(dirty ? mergeMarks(marks, attendance.data) : marksFrom(attendance.data));
  }

  if (!access.access) {
    return (
      <StateFrame title="Session" onBack={goBack} testID="audit-session-forbidden-screen">
        <ForbiddenState testID="audit-session-forbidden" />
      </StateFrame>
    );
  }

  const session = id >= 1 ? sessions.data?.find((row) => row.id === id) ?? null : null;
  const missing = id < 1 || (sessions.data !== undefined && session === null);
  const failed = (sessions.isError && sessions.data === undefined) || (attendance.isError && attendance.data === undefined);
  const ready = sessions.data !== undefined && attendance.data !== undefined;
  const attended = marks.filter((mark) => mark.attended).length;
  const subtitle = attendance.data ? `${attended} of ${marks.length} attended` : undefined;
  const canSave = access.training && marks.length > 0;

  const addPeople = (people: readonly AuditPerson[]) => {
    setDirty(true);
    setMarks((current) => {
      const seen = new Set(current.map((mark) => mark.userId));
      const added = people
        .filter((person) => person.id >= 1 && !seen.has(person.id))
        .map((person): Mark => ({ userId: person.id, name: person.name, attended: true, original: null }));
      return [...current, ...added];
    });
    setPicking(false);
  };

  const save = async () => {
    if (busy) return;
    setScoreError(undefined);
    setUntilError(undefined);
    const sharedScore = scoreText.trim();
    const sharedUntil = until.trim();
    if (sharedScore !== '') {
      const value = Number(sharedScore);
      if (!Number.isFinite(value)) {
        setScoreError('Enter the score as a number.');
        return;
      }
      if (value < 0 || value > 100) {
        setScoreError('Enter a score from 0 to 100.');
        return;
      }
    }
    if (sharedUntil !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(sharedUntil)) {
      setUntilError('Enter a date.');
      return;
    }
    const plan = attendanceChanges(id, marks, sharedScore === '' ? null : Number(sharedScore), sharedUntil === '' ? null : sharedUntil);
    if (plan.length === 0) {
      toast({ message: marks.some((mark) => mark.attended) ? 'Nothing has changed, so there is nothing to save.' : 'Choose who attended.', tone: 'danger' });
      return;
    }
    setBusy(true);
    try {
      for (const mark of plan) {
        const payload = attendancePayload(mark);
        try {
          const result = await onlineWrite(() => saveAttendance(mark, keyFor(payload)));
          if (result === OFFLINE) return;
          forget(payload);
          // This row is saved, so a retry after a later row fails starts from the row that failed.
          const saved: SavedMark = { attended: mark.status === 'attended', score: mark.score, certifiedUntil: mark.certifiedUntil };
          setMarks((current) => current.map((item) => (item.userId === mark.userId ? { ...item, original: saved } : item)));
        } catch (error) {
          const scoreMessage = fieldMessage(error, 'score');
          const untilMessage = fieldMessage(error, 'certified_until');
          if (scoreMessage) setScoreError(scoreMessage);
          if (untilMessage) setUntilError(untilMessage);
          if (!scoreMessage && !untilMessage) {
            toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : errorSentence(error as ErrorLike), tone: 'danger' });
          }
          return;
        }
      }
      setDirty(false);
      setScoreText('');
      setUntil('');
      void refreshManage(client, 'training', id, 'updated');
      toast({ message: 'Attendance saved', tone: 'success' });
    } finally {
      setBusy(false);
    }
  };

  const status = session ? sessionStatusPill(session.status) : null;

  return (
    <>
      <Screen
        testID="audit-session-screen"
        bottomInset={canSave ? 120 : 0}
        onRefresh={() => Promise.all([sessions.refetch(), attendance.refetch()])}
        refreshing={ready && (sessions.isRefetching || attendance.isRefetching)}
        navBar={
          <NavBar
            testID="audit-session-nav"
            title={session ? sessionTitle(session) : 'Session'}
            subtitle={subtitle}
            largeTitle
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={access.training && session ? <GlassButton ref={editRef} icon="pencil" accessibilityLabel="Edit session" testID="audit-session-edit" onPress={() => setEditing({ visible: true, opener: editRef })} /> : undefined}
          />
        }
      >
        <Group testID="audit-session-body">
          <OfflineNote />
          {failed ? (
            <Loaded rows={undefined} isError error={sessions.error ?? attendance.error} onRetry={() => void Promise.all([sessions.refetch(), attendance.refetch()])} retrying={sessions.isRefetching || attendance.isRefetching} emptyTitle="" errorTitle="Couldn't load this session" testID="audit-session-list">
              {null}
            </Loaded>
          ) : missing ? (
            <Loaded rows={[]} isError={false} error={null} onRetry={() => undefined} emptyTitle="This session is not on the list" emptyMessage="It may have been deleted with its programme." errorTitle="Couldn't load this session" testID="audit-session-list">
              {null}
            </Loaded>
          ) : !ready || !session ? (
            <Loaded rows={undefined} isError={false} error={null} onRetry={() => undefined} emptyTitle="" errorTitle="Couldn't load this session" testID="audit-session-list">
              {null}
            </Loaded>
          ) : (
            <>
              <Card testID="audit-session-facts">
                <Row title="Programme" value={session.program_name ?? 'Programme'} />
                <Row title="When" value={session.scheduled_date ? auditDateTime(session.scheduled_date) : 'No date'} />
                <Row title="Trainer" value={session.instructor ?? 'No trainer'} />
                <Row title="Location" value={session.location ?? 'No location'} />
                {status ? <Row title="Status" trailing={<Pill label={status.label} icon={status.icon} tone={status.tone} />} /> : null}
              </Card>
              <Text role="caption" tone="muted">
                Attendance
              </Text>
              {marks.length === 0 ? (
                <Text testID="audit-attendance-empty" tone="muted">
                  {access.training ? 'Add the people who should attend.' : 'Nobody is on this session yet.'}
                </Text>
              ) : (
                <Card testID="audit-attendance-rows">
                  {marks.map((mark) => (
                    <CheckRow
                      key={mark.userId}
                      testID={`audit-attendance-${mark.userId}`}
                      label={mark.name}
                      value={mark.attended}
                      disabled={!access.training}
                      onChange={(value) => {
                        setDirty(true);
                        setMarks((current) => current.map((item) => (item.userId === mark.userId ? { ...item, attended: value } : item)));
                      }}
                    />
                  ))}
                </Card>
              )}
              {access.training ? (
                <>
                  <Button ref={addRef} variant="secondary" label="Add people" icon="people" testID="audit-attendance-add" onPress={() => setPicking(true)} />
                  <Field testID="audit-attendance-score" label="Score for people marked attended" placeholder="Leave blank to keep each score" value={scoreText} onChange={setScoreText} error={scoreError} keyboardType="decimal-pad" />
                  <DateField testID="audit-attendance-until" label="Certified until for people marked attended" value={until} onChange={setUntil} error={untilError} clearable />
                  {!online ? (
                    <Text role="caption" tone="muted" testID="audit-attendance-offline">
                      Needs a connection. This can only be saved while you are online.
                    </Text>
                  ) : null}
                </>
              ) : (
                <Text role="caption" tone="muted">
                  You can look at who attended. You need permission to change it.
                </Text>
              )}
            </>
          )}
        </Group>
      </Screen>
      {canSave ? (
        <FloatingActionBar
          testID="audit-attendance-save"
          primary={{ label: 'Save', onPress: () => void save(), loading: busy, loadingLabel: 'Saving...', disabled: !online || busy }}
        />
      ) : null}
      <AuditPersonPicker
        testID="audit-attendance-picker"
        visible={picking}
        mode="multi"
        source="employees"
        title="Add people"
        opener={addRef}
        selected={marks.map((mark) => ({ id: mark.userId, name: mark.name, staffId: null, department: null, position: null }))}
        onDone={addPeople}
        onClose={() => setPicking(false)}
      />
      <SessionFormSheet visible={editing.visible} session={session} canWrite={access.training} opener={editing.opener} onClose={() => setEditing({ visible: false })} />
    </>
  );
}
