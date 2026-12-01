import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { ActionSheet, Avatar, Banner, Card, Group, Row, Section, Text, haptic, toast, useTheme, type SheetProps } from '@/ui';

import { saveGatePass } from '../api';
import { ApproverPicker, GROUP_TITLES, personLine } from '../components/ApproverPicker';
import { AccessGate, Frame, QueryBody } from '../components/Frame';
import { failureSentence, refreshOverview, storeBlock, useGatePass, useSaveGuard, useSettingsClient, writeBlock } from '../hooks';
import { gatePassKey, overviewKey } from '../keys';
import type { Approver, ApproverDraft, ApproverGroup, GatePass, Overview } from '../schemas';

type Opener = SheetProps['opener'];

const GROUPS: readonly { group: ApproverGroup; step: string; help: string }[] = [
  { group: 'purchasing', step: 'STEP 1 · PURCHASING AND STORE', help: 'People who may approve at the purchasing step.' },
  { group: 'finance', step: 'STEP 2 · FINANCE', help: 'People who may approve at the finance step.' },
];

const DEFAULT_NOTE = 'No one is listed, so the portal uses its own default approvers for this step.';

const key = (person: Approver) => person.staff_id.toLowerCase();

function draftOf(block: GatePass): ApproverDraft {
  return { purchasing: block.purchasing_approvers, finance: block.finance_approvers };
}

/** The two lists are the same people in the same order. */
function sameLists(a: ApproverDraft, b: ApproverDraft): boolean {
  const same = (x: Approver[], y: Approver[]) => x.length === y.length && x.every((person, index) => key(person) === key(y[index]));
  return same(a.purchasing, b.purchasing) && same(a.finance, b.finance);
}

/** The first sentence the server gave for either list ("No employee has the staff ID ..."), or null. */
function listMessage(error: unknown): string | null {
  if (!isApiError(error)) return null;
  for (const [name, messages] of Object.entries(error.fields)) {
    if (!/^(purchasing|finance)_approvers/.test(name)) continue;
    const text = messages.find((line) => typeof line === 'string' && line.trim() !== '');
    if (text) return text.trim();
  }
  return null;
}

/**
 * Gate pass flow (SET-22): the people who may approve a gate pass at each step. Add a person from a search (at least two
 * characters); remove one from the action sheet of their row; "Save" in the bar sends both lists as staff IDs. A list that
 * ends up empty means the portal's own default approvers, which the screen says. A staff ID that matches nobody any more
 * stays on the list, with its ID, so that it can be removed. The lists follow the server until the person edits them; a
 * change made elsewhere then does not wipe the edit. Offline, everything is grey and the lists stay readable.
 */
export function GatePassScreen() {
  return (
    <AccessGate title="Gate pass flow">
      <GatePassBody />
    </AccessGate>
  );
}

function GatePassBody() {
  const query = useGatePass();
  const client = useSettingsClient();
  const online = useIsOnline();
  const { space } = useTheme();
  const guard = useSaveGuard();
  const [edited, setEdited] = useState<ApproverDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState<ApproverGroup | null>(null);
  const [picked, setPicked] = useState<{ group: ApproverGroup; person: Approver; opener: Opener } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const addPurchasing = useRef<View>(null);
  const addFinance = useRef<View>(null);

  const server = query.data ? draftOf(query.data) : undefined;
  const dirty = edited !== null && server !== undefined && !sameLists(edited, server);
  const draft = dirty ? edited : server;

  const edit = (group: ApproverGroup, update: (list: Approver[]) => Approver[]) => {
    // While a save is out the lists are locked: the saved answer replaces the draft, so an edit made now would be lost.
    if (!draft || saving) return;
    setProblem(null);
    setEdited({ ...draft, [group]: update(draft[group]) });
  };

  const add = (group: ApproverGroup, person: Approver) => {
    edit(group, (list) => (list.some((item) => key(item) === key(person)) ? list : [...list, person]));
  };

  const remove = (group: ApproverGroup, person: Approver) => edit(group, (list) => list.filter((item) => key(item) !== key(person)));

  const save = async () => {
    if (!draft || !dirty || !guard.enter()) return;
    setSaving(true);
    setProblem(null);
    try {
      const saved = await saveGatePass(draft);
      storeBlock(client, gatePassKey(), saved);
      writeBlock<Overview>(client, overviewKey(), (overview) => ({
        ...overview,
        gate_pass: {
          purchasing: saved.purchasing_approvers.length,
          finance: saved.finance_approvers.length,
          purchasing_uses_default: saved.purchasing_uses_default,
          finance_uses_default: saved.finance_uses_default,
        },
      }));
      refreshOverview(client);
      setEdited(null);
      toast({ message: 'Approvers saved' });
    } catch (error) {
      const message = listMessage(error);
      if (message) setProblem(message);
      else {
        haptic('error');
        toast({ message: failureSentence(error), tone: 'danger' });
      }
    } finally {
      guard.leave();
      setSaving(false);
    }
  };

  const refs: Record<ApproverGroup, React.RefObject<View | null>> = { purchasing: addPurchasing, finance: addFinance };

  return (
    <Frame
      testID="gate-pass-screen"
      title="Gate pass flow"
      onRefresh={() => query.refetch()}
      trailing={{
        label: saving ? 'Saving…' : 'Save',
        disabled: !online || saving || !dirty,
        onPress: () => void save(),
        testID: 'gate-pass-save',
      }}
    >
      <QueryBody query={query} title="the approvers" rows={4}>
        {(block) => {
          const lists = draft ?? draftOf(block);
          return (
            <>
              <Group>
                <Text role="subhead" tone="muted" style={{ marginHorizontal: space.xs }}>
                  A gate pass is approved in order: Purchasing and Store, then Finance, then Security.
                </Text>
              </Group>
              {problem ? (
                <Group>
                  <Banner testID="gate-pass-problem" tone="danger" icon="alert" title={problem} />
                </Group>
              ) : null}
              {GROUPS.map(({ group, step, help }) => {
                const people = lists[group];
                return (
                  <Group key={group} footer={people.length === 0 ? DEFAULT_NOTE : help}>
                    <Section title={step} variant="small">
                      <Card testID={`gate-pass-${group}`} separatorInset={72}>
                        {people.map((person) => (
                          <ApproverRow
                            key={person.staff_id}
                            group={group}
                            person={person}
                            onPress={(opener) => setPicked({ group, person, opener })}
                          />
                        ))}
                        <Row
                          ref={refs[group]}
                          testID={`gate-pass-add-${group}`}
                          icon="plus"
                          title="Add approver"
                          disabled={!online || saving}
                          chevron
                          separatorInset={16}
                          onPress={() => {
                            setAdding(group);
                            setPickerOpen(true);
                          }}
                          accessibilityHint={`Search for someone to add to ${GROUP_TITLES[group]}`}
                        />
                      </Card>
                    </Section>
                  </Group>
                );
              })}
            </>
          );
        }}
      </QueryBody>

      <ActionSheet
        visible={picked !== null}
        onClose={() => setPicked(null)}
        title={picked ? (picked.person.name ?? picked.person.staff_id) : undefined}
        message={picked ? `On the ${GROUP_TITLES[picked.group]} list.` : undefined}
        opener={picked?.opener}
        actions={
          picked
            ? [
                {
                  label: 'Remove',
                  destructive: true,
                  disabled: !online || saving,
                  onPress: () => remove(picked.group, picked.person),
                },
              ]
            : []
        }
      />
      <ApproverPicker
        visible={pickerOpen && adding !== null}
        group={adding ?? 'purchasing'}
        taken={adding && draft ? draft[adding].map((person) => person.staff_id) : []}
        opener={adding ? refs[adding] : undefined}
        onClose={() => setPickerOpen(false)}
        onPick={(person) => {
          if (adding) add(adding, person);
          setPickerOpen(false);
        }}
      />
    </Frame>
  );
}

function ApproverRow({
  group,
  person,
  onPress,
}: {
  group: ApproverGroup;
  person: Approver;
  onPress: (opener: React.RefObject<View | null>) => void;
}) {
  const ref = useRef<View>(null);
  const name = person.name ?? person.staff_id;
  return (
    <Row
      ref={ref}
      testID={`approver-${group}-${person.staff_id}`}
      leading={<Avatar name={name} uri={person.avatar_url} />}
      title={name}
      subtitle={person.known ? personLine(person) : `${person.staff_id} · Not on the staff list any more`}
      chevron
      separatorInset={72}
      onPress={() => onPress(ref)}
      accessibilityHint="Opens remove"
    />
  );
}
