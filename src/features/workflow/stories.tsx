/**
 * Gallery entries for the workflow kit: one per visual component. The dev gallery lists every stories array; each story
 * renders inside the gallery's ThemeProvider, sheet host and toast host. The people and numbers here are made up.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';

import { createQueryClient } from '@/lib/query';
import { Button, Card, Field, Group, Row, Section, Text, TextArea, toast, useTheme, type Story } from '@/ui';

import { ApprovalRoute } from './ApprovalRoute';
import { ApproveBar } from './ApproveBar';
import { CollapsingItem } from './CollapsingItem';
import { CursorList } from './CursorList';
import { FactsCard } from './FactsCard';
import { FormScreen } from './FormScreen';
import { ModalDetail } from './ModalDetail';
import { OutBackCard } from './OutBackCard';
import { ParticipantList } from './ParticipantList';
import { PersonHeader } from './PersonHeader';
import { QrCard } from './QrCard';
import { QrScanner } from './QrScanner';
import { RejectSheet } from './RejectSheet';
import { StaffPicker } from './StaffPicker';
import { StatusPill } from './StatusPill';
import { applyFieldErrors } from './formErrors';
import type { Person, Step } from './types';
import { UndoOutboxProvider, useUndoableAction, type UndoOutbox } from './useUndoableAction';

const PEOPLE: Person[] = [
  { id: 1, staff_id: 'TEST0001', name: 'Alex Example', department: 'Front Office', position: 'Guest Relations', avatar_url: null },
  { id: 2, staff_id: 'TEST0002', name: 'Sam Sample', department: 'Front Office', position: 'Receptionist', avatar_url: null },
  { id: 3, staff_id: 'TEST0003', name: 'Robin Placeholder', department: 'Housekeeping', position: 'Supervisor', avatar_url: null },
  { id: null, staff_id: 'TEST0004', name: 'Jordan Demo', department: null, position: null, avatar_url: null },
];

const STEPS: Step[] = [
  { key: 'submitted', label: 'Submitted', state: 'done', by: 'Alex Example', at: 'Sat 21 Nov, 10:12' },
  { key: 'hod', label: 'Head of department', state: 'now', remarks: 'Waiting for your decision' },
  { key: 'hr', label: 'HR', state: 'waiting', remarks: 'Next, usually within 2 hours' },
  { key: 'security', label: 'Security', state: 'waiting', remarks: 'Checks the pass at the jetty' },
];

const REFUSED_STEPS: Step[] = [
  { key: 'submitted', label: 'Submitted', state: 'done', by: 'Alex Example', at: 'Sat 21 Nov, 10:12' },
  { key: 'hod', label: 'Head of department', state: 'rejected', by: 'Sam Sample', at: 'Sat 21 Nov, 11:40', remarks: 'Clashes with roster' },
  { key: 'hr', label: 'HR', state: 'waiting' },
];

const REASONS = ['Short-staffed', 'Clashes with roster', 'Need more detail', 'Other'];

/** A fixed-height box, so a story that fills its parent (a list, a screen) has something to fill. */
function Frame({ height, children }: { height: number; children: React.ReactNode }) {
  const { color } = useTheme();
  return (
    <View style={{ height, borderRadius: 18, overflow: 'hidden', backgroundColor: color.bg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.sep }}>
      {children}
    </View>
  );
}

function Gap({ children }: { children: React.ReactNode }) {
  const { space } = useTheme();
  return <View style={{ gap: space.md }}>{children}</View>;
}

function StatusPillStory() {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
      <StatusPill tone="coral" icon="clock" label="Waiting for you" />
      <StatusPill tone="teal" icon="check" label="Approved by you" />
      <StatusPill tone="danger" icon="x" label="Rejected" />
      <StatusPill tone="sky" icon="clock" label="Waiting for HR" />
      <StatusPill tone="grey" icon="circle-dash" label="Draft" />
    </View>
  );
}

function PersonHeaderStory() {
  return (
    <Gap>
      <PersonHeader person={PEOPLE[0]} status={{ tone: 'coral', icon: 'clock', label: 'Waiting for you' }} />
      <PersonHeader person={PEOPLE[3]} />
    </Gap>
  );
}

function OutBackStory() {
  return (
    <OutBackCard
      out={{ time: '14:00', date: 'Tue 24 Nov' }}
      back={{ time: '18:00', date: 'Wed 25 Nov' }}
      duration="1 day 4 h"
      style={{ marginHorizontal: 0 }}
    />
  );
}

function FactsStory() {
  return (
    <FactsCard
      style={{ marginHorizontal: 0 }}
      facts={[
        { label: 'Purpose', value: 'Family visit for a graduation.' },
        { label: 'Transport', value: 'Seaplane', icon: 'plane' },
        { label: 'Going to', value: 'Malé', icon: 'pin' },
      ]}
    />
  );
}

function RouteStory() {
  return (
    <Gap>
      <ApprovalRoute style={{ marginHorizontal: 0 }} steps={STEPS} icons={{ hod: 'me', hr: 'people', security: 'shield' }} />
      <ApprovalRoute style={{ marginHorizontal: 0 }} steps={REFUSED_STEPS} />
    </Gap>
  );
}

function ApproveBarStory() {
  const [key, setKey] = useState(0);
  const [log, setLog] = useState('Press Approve');
  return (
    <Gap>
      <Frame height={140}>
        <ApproveBar
          resetKey={key}
          bottom={20}
          onApprove={() => setLog('onApprove ran')}
          onReject={() => setLog('Reject pressed')}
          onSettled={() => setLog('onSettled: close the detail now')}
        />
      </Frame>
      <Text role="caption" tone="muted">
        {log}
      </Text>
      <Button size="sm" variant="secondary" label="Start again" onPress={() => setKey((n) => n + 1)} />
      <Frame height={140}>
        <ApproveBar bottom={20} approveDisabled rejectBusy onApprove={() => undefined} onReject={() => undefined} />
      </Frame>
    </Gap>
  );
}

function RejectSheetStory() {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState('Nothing sent yet');
  const [barKey, setBarKey] = useState(0);
  // The bar's Reject button opens the sheet, so the sheet gives screen reader focus back to it when it closes.
  const rejectButtonRef = useRef<View>(null);
  return (
    <Gap>
      <Frame height={100}>
        <ApproveBar
          bottom={20}
          resetKey={barKey}
          rejectRef={rejectButtonRef}
          onApprove={() => setResult('Approve pressed')}
          onSettled={() => setBarKey((n) => n + 1)}
          onReject={() => setOpen(true)}
        />
      </Frame>
      <Text role="caption" tone="muted">
        {result}
      </Text>
      <RejectSheet
        visible={open}
        onClose={() => setOpen(false)}
        opener={rejectButtonRef}
        onSubmit={({ reason }) => {
          setResult(reason);
          setOpen(false);
        }}
        reasons={REASONS}
        title="Reject this exit pass?"
        subtitle="Alex will see your reason in CoraFlow."
        noteLabel="Note for Alex (optional)"
      />
    </Gap>
  );
}

function CollapsingStory() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <Gap>
      <Button size="sm" label={collapsed ? 'Bring the row back' : 'Fold the row away'} onPress={() => setCollapsed((on) => !on)} />
      <Card>
        <CollapsingItem collapsed={collapsed}>
          <Row title="Alex Example" subtitle="Out Tue 14:00, back Wed 18:00" />
        </CollapsingItem>
        <Row title="Sam Sample" subtitle="Out Wed 09:00, back Wed 17:30" />
      </Card>
    </Gap>
  );
}

function CursorListStory() {
  const client = useMemo(() => createQueryClient(), []);
  // The cache keeps its answers for a day (a timer per query): let go of them when the story closes.
  useEffect(() => () => client.clear(), [client]);
  const [mode, setMode] = useState<'rows' | 'empty' | 'slow'>('rows');
  const fetchPage = async (cursor: string | undefined) => {
    await new Promise((resolve) => setTimeout(resolve, mode === 'slow' ? 1500 : 250));
    if (mode === 'empty') return { data: [] as Person[], meta: { next_cursor: null } };
    const start = cursor ? Number(cursor) : 0;
    const rows = Array.from({ length: 6 }, (_, i) => ({
      ...PEOPLE[(start + i) % 3],
      staff_id: `TEST${String(start + i + 1).padStart(4, '0')}`,
    }));
    return { data: rows, meta: { next_cursor: start + 6 < 18 ? String(start + 6) : null } };
  };
  return (
    <QueryClientProvider client={client}>
      <Gap>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button size="sm" variant="secondary" label="Rows" onPress={() => setMode('rows')} />
          <Button size="sm" variant="secondary" label="Empty" onPress={() => setMode('empty')} />
          <Button size="sm" variant="secondary" label="Slow" onPress={() => setMode('slow')} />
        </View>
        <Frame height={420}>
          <CursorList
            key={mode}
            queryKey={['workflow_story', 'list', mode]}
            fetchPage={fetchPage}
            keyExtractor={(person) => person.staff_id}
            renderItem={({ item }) => <Row title={item.name} subtitle={`${item.department ?? ''} · ${item.staff_id}`} />}
            empty={{ title: 'All caught up', message: 'New passes from your team will appear here.' }}
            // A story's answers are not worth a day in the cache.
            queryOptions={{ gcTime: 1000 }}
          />
        </Frame>
      </Gap>
    </QueryClientProvider>
  );
}

function ModalDetailStory() {
  return (
    <Frame height={620}>
      <ModalDetail
        title="Exit pass"
        onClose={() => toast({ message: 'Close pressed', tone: 'info' })}
        animateIn={false}
        footer={<ApproveBar bottom={16} onApprove={() => undefined} onReject={() => undefined} />}
      >
        <PersonHeader person={PEOPLE[0]} status={{ tone: 'coral', icon: 'clock', label: 'Waiting for you' }} />
        <OutBackCard out={{ time: '14:00', date: 'Tue 24 Nov' }} back={{ time: '18:00', date: 'Wed 25 Nov' }} duration="1 day 4 h" />
        <FactsCard facts={[{ label: 'Purpose', value: 'Family visit' }, { label: 'Going to', value: 'Malé', icon: 'pin' }]} />
        <ApprovalRoute steps={STEPS} icons={{ hod: 'me', hr: 'people', security: 'shield' }} />
      </ModalDetail>
    </Frame>
  );
}

function StaffPickerStory() {
  const [single, setSingle] = useState(false);
  const [multi, setMulti] = useState(false);
  const [chosen, setChosen] = useState<Person[]>([]);
  const search = async (query: string) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const q = query.toLowerCase();
    return PEOPLE.filter((person) => q === '' || person.name.toLowerCase().includes(q) || person.staff_id.toLowerCase().includes(q));
  };
  return (
    <Gap>
      <Button size="sm" label="Choose one person" onPress={() => setSingle(true)} />
      <Button size="sm" variant="secondary" label="Choose up to 3 people" onPress={() => setMulti(true)} />
      <Text role="caption" tone="muted">
        {chosen.length ? chosen.map((person) => person.name).join(', ') : 'No one chosen yet'}
      </Text>
      <StaffPicker
        visible={single}
        onClose={() => setSingle(false)}
        search={search}
        onPick={(person) => setChosen([person])}
      />
      <StaffPicker
        visible={multi}
        onClose={() => setMulti(false)}
        search={search}
        mode="multi"
        max={3}
        selected={chosen}
        onDone={setChosen}
      />
    </Gap>
  );
}

function ParticipantsStory() {
  const { color } = useTheme();
  return (
    <ParticipantList
      style={{ marginHorizontal: 0 }}
      people={PEOPLE}
      renderTrailing={(person) => (person.id === 1 ? <Text role="caption" style={{ color: color.muted }}>Host</Text> : null)}
    />
  );
}

function QrStory() {
  return <QrCard value="GP-TEST-0001" label="Gate pass GP-TEST-0001" caption="Show this at the gate" />;
}

function ScannerStory() {
  const [last, setLast] = useState('Nothing scanned yet');
  return (
    <Gap>
      <Frame height={420}>
        <QrScanner onCode={(value) => setLast(value)} onManualEntry={() => setLast('Type the number instead pressed')} />
      </Frame>
      <Text role="caption" tone="muted">
        {last}
      </Text>
    </Gap>
  );
}

function FormStory() {
  const form = useForm<{ purpose: string; note: string }>({ defaultValues: { purpose: '', note: '' } });
  const { space } = useTheme();
  return (
    <Frame height={560}>
      <FormScreen
        title="New exit pass"
        dirty={form.formState.isDirty}
        onClose={() => toast({ message: 'Form closed', tone: 'info' })}
        submitLabel="Send for approval"
        footnote="Your head of department will see this first."
        onSubmit={() => {
          // A 422 from the server puts its words under the input.
          applyFieldErrors(form, { fields: { purpose: ['Say where you are going.'] } });
        }}
      >
        <Group>
          <Section title="Details">
            <Card padded>
              <View style={{ gap: space.md }}>
                <Controller
                  control={form.control}
                  name="purpose"
                  render={({ field, fieldState }) => <Field label="Purpose" {...field} error={fieldState.error?.message} />}
                />
                <Controller control={form.control} name="note" render={({ field }) => <TextArea label="Note" {...field} />} />
              </View>
            </Card>
          </Section>
        </Group>
      </FormScreen>
    </Frame>
  );
}

function UndoStory() {
  const log = useMemo(() => ({ sent: [] as string[] }), []);
  // A pretend outbox for the gallery: it keeps the write for the Undo window and can cancel it.
  const outbox = useMemo<UndoOutbox>(
    () => ({
      enqueue: async () => {
        const id = `story-${log.sent.length + 1}`;
        log.sent.push(id);
        return id;
      },
      cancel: async () => true,
    }),
    [log],
  );
  const [state, setState] = useState('Approve it, then press Undo in the toast');
  return (
    <UndoOutboxProvider outbox={outbox}>
      <UndoButton state={state} setState={setState} />
    </UndoOutboxProvider>
  );
}

function UndoButton({ state, setState }: { state: string; setState: (text: string) => void }) {
  const undoable = useUndoableAction();
  return (
    <Gap>
      <Button
        size="sm"
        label="Approve"
        onPress={() =>
          void undoable.run({
            enqueue: { module: 'story', kind: 'approve', method: 'POST', path: '/stories/1/approve' },
            optimistic: () => setState('Approved (optimistic)'),
            rollback: () => setState('Undone: nothing was sent'),
            message: 'Approved',
          })
        }
      />
      <Text role="caption" tone="muted">
        {state}
      </Text>
    </Gap>
  );
}

export const stories: Story[] = [
  { id: 'workflow-status-pill', title: 'StatusPill', render: () => <StatusPillStory /> },
  { id: 'workflow-person-header', title: 'PersonHeader', render: () => <PersonHeaderStory /> },
  { id: 'workflow-out-back-card', title: 'OutBackCard', render: () => <OutBackStory /> },
  { id: 'workflow-facts-card', title: 'FactsCard', render: () => <FactsStory /> },
  { id: 'workflow-approval-route', title: 'ApprovalRoute', render: () => <RouteStory /> },
  { id: 'workflow-approve-bar', title: 'ApproveBar', render: () => <ApproveBarStory /> },
  { id: 'workflow-reject-sheet', title: 'RejectSheet', render: () => <RejectSheetStory /> },
  { id: 'workflow-undo', title: 'useUndoableAction', render: () => <UndoStory /> },
  { id: 'workflow-collapsing-item', title: 'CollapsingItem', render: () => <CollapsingStory /> },
  { id: 'workflow-cursor-list', title: 'CursorList', render: () => <CursorListStory /> },
  { id: 'workflow-modal-detail', title: 'ModalDetail', render: () => <ModalDetailStory /> },
  { id: 'workflow-staff-picker', title: 'StaffPicker', render: () => <StaffPickerStory /> },
  { id: 'workflow-participant-list', title: 'ParticipantList', render: () => <ParticipantsStory /> },
  { id: 'workflow-qr-card', title: 'QrCard', render: () => <QrStory /> },
  { id: 'workflow-qr-scanner', title: 'QrScanner', render: () => <ScannerStory /> },
  { id: 'workflow-form-screen', title: 'FormScreen', render: () => <FormStory /> },
];
