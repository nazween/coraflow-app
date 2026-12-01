import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { StaffPicker, type Person, type StaffSearch } from '@/features/opskit';
import { useIsOnline } from '@/lib/net';

import { Button, Card, Group, LinkButton, Pill, Row, Section, Switch, Text, confirm, toast, useTheme } from '@/ui';

import { saveLogReminders, saveReminders } from '../api';
import { failureSentence, isHandledElsewhere, useAdminWrites, useGateway } from '../hooks';
import { LOG_KINDS, LOG_KIND_LABELS, logReminderBody, refusedRecipients, reminderBody, type LogCard, type RefusedRecipient, type RolloverCard } from '../schemas';
import { gatewayLook } from './StatusPills';

/** The server allows at most 50 recipients on a card. */
export const MAX_RECIPIENTS = 50;

interface CardState {
  enabled: boolean;
  recipients: readonly Person[];
}

function sortedIds(people: readonly Person[]): string[] {
  return people.map((person) => (person.id === null ? person.name : String(person.id))).sort();
}

function sameRecipients(a: readonly Person[], b: readonly Person[]): boolean {
  const left = sortedIds(a);
  const right = sortedIds(b);
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** "Test Admin One and Test Admin Two", "A, B and C", or "nobody". */
export function namesOf(people: readonly Person[]): string {
  const names = people.map((person) => person.name);
  if (names.length === 0) return 'nobody';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * What the person has in hand on one card: the switch and the recipients. It starts from the server's card and follows every new answer
 * (a read after a save, or one that a visit notice asked for) as long as nothing was changed. With unsaved changes in hand, a new answer
 * does not wipe them.
 */
function useCardDraft(server: CardState) {
  const copy = (card: CardState): CardState => ({ enabled: card.enabled, recipients: [...card.recipients] });
  const [draft, setDraft] = useState<CardState | null>(null);
  const [base, setBase] = useState<CardState>(server);
  const current = draft ?? copy(server);
  const dirty = current.enabled !== server.enabled || !sameRecipients(current.recipients, server.recipients);
  if (server !== base) {
    setBase(server);
    if (!dirty) setDraft(copy(server));
  }
  return {
    enabled: current.enabled,
    recipients: current.recipients,
    dirty,
    setEnabled: (enabled: boolean) => setDraft((held) => ({ enabled, recipients: (held ?? server).recipients })),
    setRecipients: (recipients: Person[]) => setDraft((held) => ({ enabled: (held ?? server).enabled, recipients })),
  };
}

/** The picker only ever offers the people the server offers: it searches that list and nothing else. */
function searchIn(people: readonly Person[]): StaffSearch {
  return (text) => {
    const term = text.trim().toLowerCase();
    return Promise.resolve(people.filter((person) => person.name.toLowerCase().includes(term) || person.staff_id.toLowerCase().includes(term)));
  };
}

function Recipients({ people, testID, describe }: { people: readonly Person[]; testID: string; describe: (person: Person) => string | undefined }) {
  const { space } = useTheme();
  if (people.length === 0) {
    return (
      <Text role="caption" tone="muted">
        Nobody is chosen.
      </Text>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      {people.map((person, index) => (
        <Row key={`${person.staff_id || person.name}-${index}`} testID={`${testID}-person-${person.staff_id}`} icon="people" title={person.name} subtitle={describe(person)} />
      ))}
    </View>
  );
}

/** What the server said about the people it refused: each name with the sentence. */
function Refused({ refused, testID }: { refused: readonly RefusedRecipient[]; testID: string }) {
  const { space } = useTheme();
  if (refused.length === 0) return null;
  return (
    <View testID={testID} style={{ gap: space.xs }} accessibilityLiveRegion="assertive">
      <Text role="subhead" tone="danger">
        These people were not saved. Choose them from the list.
      </Text>
      {refused.map((item, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: space.sm }}>
          <Text role="subhead">{item.person?.name ?? 'One of the people chosen'}</Text>
          <Text role="subhead" tone="muted" style={{ flex: 1 }}>
            {item.message}
          </Text>
        </View>
      ))}
    </View>
  );
}

function CardFrame({ title, testID, children }: { title: string; testID: string; children: React.ReactNode }) {
  return (
    <Group testID={`${testID}-card`}>
      <Section title={title}>
        <Card padded>{children}</Card>
      </Section>
    </Group>
  );
}

/** Room between the parts of a card: one line of the theme's spacing. */
function Gap() {
  const { space } = useTheme();
  return <View style={{ height: space.lg }} />;
}

/** Said under a card's Save button while the phone is offline: the save is a write, and every admin write is online only. */
function OfflineNote({ testID }: { testID: string }) {
  const { space } = useTheme();
  return (
    <Text testID={testID} role="caption" tone="muted" style={{ marginTop: space.xs, textAlign: 'center' }}>
      Saving these settings needs a connection.
    </Text>
  );
}

/**
 * "Rollover reminder by WhatsApp" (HK-21): the switch, the recipients, the state of the WhatsApp gateway and the last reminder. Saving
 * sends nothing (the scheduled command sends the one reminder a day); it does decide who gets a real message, so a change of the
 * recipients asks the question first. The save is online only, like every admin write: offline, the button is off and the card says why.
 */
export function RolloverReminderCard({ card, onSaved }: { card: RolloverCard; onSaved: () => void }) {
  const testID = 'hk-admin-rollover';
  const online = useIsOnline();
  const { busy, run } = useAdminWrites();
  const draft = useCardDraft(card);
  const [picker, setPicker] = useState(false);
  const [refused, setRefused] = useState<RefusedRecipient[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const gateway = useGateway(card.gateway);
  const changeRef = useRef<View>(null);
  const saveRef = useRef<View>(null);

  const { enabled, recipients, dirty } = draft;
  const ids = recipients.map((person) => person.id).filter((id): id is number => id !== null);
  const recipientsChanged = !sameRecipients(recipients, card.recipients);
  const withoutPhone = recipients.filter((person) => card.pickable.find((offer) => offer.id === person.id)?.has_phone === false).length;
  const describe = (person: Person) => {
    const offer = card.pickable.find((candidate) => candidate.id === person.id);
    return [offer?.role ?? person.department, offer?.has_phone === false ? 'No phone number' : null].filter(Boolean).join(' · ') || undefined;
  };

  const save = async () => {
    setRefused([]);
    setFailure(null);
    if (recipientsChanged) {
      const yes = await confirm({
        title: 'Change who gets the WhatsApp reminder?',
        message: `One WhatsApp message a day goes to ${namesOf(recipients)}.`,
        confirmLabel: 'Save',
        opener: saveRef,
      });
      if (!yes) return;
    }
    const outcome = await run(() => saveReminders(reminderBody(enabled, ids)), { quiet: true });
    if (!outcome.ok) {
      if (!outcome.skipped && !isHandledElsewhere(outcome.error)) {
        const refusedNow = refusedRecipients(outcome.error, 'user_ids', ids, card.pickable);
        if (refusedNow.length > 0) setRefused(refusedNow);
        else setFailure(failureSentence(outcome.error));
      }
      return;
    }
    toast({ message: outcome.value.data.message || 'Rollover reminder settings saved.' });
    onSaved();
  };

  const look = gatewayLook(gateway.data?.state ?? null);
  const last = card.last;

  return (
    <>
      <CardFrame title="Rollover reminder by WhatsApp" testID={testID}>
        <Text role="subhead">
          {`If the TV board is still on an earlier day at ${card.reminder_time}, one WhatsApp message goes to the people chosen below. At most one message a day. The Day rollover itself stays a manual step in the TV admin.`}
        </Text>
        <Gap />
        <Row title="Send the reminder" trailing={<Switch testID={`${testID}-switch`} value={enabled} onChange={draft.setEnabled} accessibilityLabel="Send the reminder" disabled={busy} />} />
        <Gap />
        <Text role="subhead">{recipients.length === 0 ? 'Recipients' : `Recipients · ${recipients.length}`}</Text>
        <Recipients people={recipients} testID={testID} describe={describe} />
        {enabled && recipients.length === 0 ? (
          <Text role="subhead" tone="coralInk">
            The reminder is switched on but nobody is chosen, so no message will be sent.
          </Text>
        ) : null}
        {withoutPhone > 0 ? (
          <Text role="subhead" tone="coralInk">
            A chosen person with no phone number is skipped. Add the number on their profile.
          </Text>
        ) : null}
        <Gap />
        <View ref={changeRef}>
          <Button testID={`${testID}-change`} label="Change recipients" variant="secondary" size="sm" disabled={busy} onPress={() => setPicker(true)} />
        </View>

        <Gap />
        <Row
          testID="hk-admin-gateway"
          icon="msg"
          title={gateway.data?.label ?? 'WhatsApp gateway'}
          subtitle={gateway.data?.note ?? undefined}
          trailing={<Pill label={look.label} icon={look.icon} tone={look.tone} />}
          accessibilityLabel={`WhatsApp gateway, ${look.label}.${gateway.data?.note ? ` ${gateway.data.note}` : ''}`}
        />
        {gateway.isError ? <LinkButton label="Try again" size="sm" onPress={() => void gateway.refetch()} /> : null}
        <Gap />
        <Row
          icon="history"
          title="Last reminder"
          subtitle={last ? [last.date_label, last.status, last.reason, last.no_phone.length > 0 ? `Skipped, no phone number: ${last.no_phone.join(', ')}` : null].filter(Boolean).join(' · ') : 'No reminder has been needed yet.'}
          value={last ? `${last.messages} ${last.messages === 1 ? 'message' : 'messages'}` : undefined}
        />
        <Gap />
        <Refused refused={refused} testID={`${testID}-refused`} />
        {failure ? (
          <Text testID={`${testID}-failure`} role="subhead" tone="danger">
            {failure}
          </Text>
        ) : null}
        <View ref={saveRef}>
          <Button testID={`${testID}-save`} label="Save reminder" disabled={!dirty || busy || !online} loading={busy} onPress={() => void save()} block />
          {!online ? <OfflineNote testID={`${testID}-offline`} /> : null}
        </View>
      </CardFrame>

      <StaffPicker
        visible={picker}
        onClose={() => setPicker(false)}
        mode="multi"
        max={MAX_RECIPIENTS}
        title="Recipients of the WhatsApp reminder"
        subtitle="Only housekeeping admins and portal admins can be chosen."
        search={searchIn(card.pickable)}
        selected={recipients}
        onDone={draft.setRecipients}
        opener={changeRef}
        testID={`${testID}-picker`}
      />
    </>
  );
}

/**
 * "Log reminders by notification" (HK-23): the switch, the recipients and what was last sent. The save is online only, like every admin
 * write: offline, the button is off and the card says why.
 */
export function LogReminderCard({ card, onSaved }: { card: LogCard; onSaved: () => void }) {
  const testID = 'hk-admin-log';
  const { space } = useTheme();
  const online = useIsOnline();
  const { busy, run } = useAdminWrites();
  const draft = useCardDraft(card);
  const [picker, setPicker] = useState(false);
  const [refused, setRefused] = useState<RefusedRecipient[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const changeRef = useRef<View>(null);

  const { enabled, recipients, dirty } = draft;
  const ids = recipients.map((person) => person.id).filter((id): id is number => id !== null);
  const describe = (person: Person) => {
    const offer = card.pickable.find((candidate) => candidate.id === person.id);
    return [offer?.position ?? person.department, offer ? (offer.has_push ? 'App notifications on' : 'No app notifications: sees them in the bell') : null].filter(Boolean).join(' · ') || undefined;
  };

  const save = async () => {
    setRefused([]);
    setFailure(null);
    const outcome = await run(() => saveLogReminders(logReminderBody(enabled, ids)), { quiet: true });
    if (!outcome.ok) {
      if (!outcome.skipped && !isHandledElsewhere(outcome.error)) {
        const refusedNow = refusedRecipients(outcome.error, 'log_user_ids', ids, card.pickable);
        if (refusedNow.length > 0) setRefused(refusedNow);
        else setFailure(failureSentence(outcome.error));
      }
      return;
    }
    toast({ message: outcome.value.data.message || 'Log reminder settings saved.' });
    onSaved();
  };

  const lastWords = (kind: (typeof LOG_KINDS)[number]): string => {
    const row = card.last[kind];
    if (!row) return 'Not yet';
    return [row.date, row.status === 'sent' ? `Sent to ${row.sent}` : row.status, row.reason].filter(Boolean).join(' · ');
  };

  return (
    <>
      <CardFrame title="Log reminders by notification" testID={testID}>
        <Text role="subhead">
          An hour before each service closes, every attendant with rooms not logged gets a notification naming them, and the people chosen below are told who is behind. When the service closes they get a summary. Nothing is sent to anyone who has logged everything. At most once a day each.
        </Text>
        <Gap />
        <Text role="subhead">{`Morning · reminder ${card.times.morning.reminder} · closes ${card.times.morning.cutoff}`}</Text>
        <Text role="subhead">{`Evening · reminder ${card.times.evening.reminder} · closes ${card.times.evening.cutoff}`}</Text>
        <Text role="caption" tone="muted">
          {'The times follow the TV settings "Lock morning service at" and "End of service day".'}
        </Text>
        <Gap />
        <Row title="Send the reminders" trailing={<Switch testID={`${testID}-switch`} value={enabled} onChange={draft.setEnabled} accessibilityLabel="Send the reminders" disabled={busy} />} />
        <Gap />
        <Text role="subhead">{recipients.length === 0 ? 'Who gets the notice and the summary' : `Who gets the notice and the summary · ${recipients.length}`}</Text>
        <Recipients people={recipients} testID={testID} describe={describe} />
        <Gap />
        <View ref={changeRef}>
          <Button testID={`${testID}-change`} label="Change recipients" variant="secondary" size="sm" disabled={busy} onPress={() => setPicker(true)} />
        </View>
        <Gap />
        <Text role="subhead">Last sent</Text>
        <View style={{ gap: space.xs }}>
          {LOG_KINDS.map((kind: (typeof LOG_KINDS)[number], index: number) => (
            <View key={kind} style={{ flexDirection: 'row', gap: space.sm }}>
              <Text role="subhead" tone="lagoon" style={{ minWidth: 132 }}>
                {LOG_KIND_LABELS[kind]}
              </Text>
              <Text role="subhead" tone="muted" style={{ flex: 1 }} testID={`${testID}-last-${index}`}>
                {lastWords(kind)}
              </Text>
            </View>
          ))}
        </View>
        <Gap />
        <Refused refused={refused} testID={`${testID}-refused`} />
        {failure ? (
          <Text testID={`${testID}-failure`} role="subhead" tone="danger">
            {failure}
          </Text>
        ) : null}
        <View>
          <Button testID={`${testID}-save`} label="Save log reminders" disabled={!dirty || busy || !online} loading={busy} onPress={() => void save()} block />
          {!online ? <OfflineNote testID={`${testID}-offline`} /> : null}
        </View>
      </CardFrame>

      <StaffPicker
        visible={picker}
        onClose={() => setPicker(false)}
        mode="multi"
        max={MAX_RECIPIENTS}
        title="Who gets the notice and the summary"
        subtitle="Only housekeeping admins can be chosen."
        search={searchIn(card.pickable)}
        selected={recipients}
        onDone={draft.setRecipients}
        opener={changeRef}
        testID={`${testID}-picker`}
      />
    </>
  );
}
