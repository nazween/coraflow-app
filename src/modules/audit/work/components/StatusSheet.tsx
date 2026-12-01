/**
 * The two sheets the detail screens act with: the list of statuses a record can move to (the website's own buttons, one step at a time)
 * and the question that resolves an issue with a note. And the list a form shows when a field has too many choices for chips.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';

import { ActionSheet, Button, Card, Icon, Row, SearchField, Sheet, TextArea, Text, useTheme, type ActionSheetAction, type SheetProps } from '@/ui';

import { actionStatusPill, investigationStatusPill, issueStatusPill, statusTargets, type WorkKind } from '../format';
import { COMMENT_MAX } from '../schemas';

const pillOf = (kind: WorkKind, status: string) => (kind === 'action' ? actionStatusPill : kind === 'issue' ? issueStatusPill : investigationStatusPill)(status);

export interface StatusSheetProps {
  visible: boolean;
  onClose: () => void;
  kind: WorkKind;
  /** The status the record has now. The sheet offers what the website offers from it, and nothing else. */
  current: string;
  onChoose: (status: string) => void;
  opener?: SheetProps['opener'];
}

/**
 * Change status: an action sheet whose rows are the statuses the website's detail offers from the present one (Start progress, Hold,
 * Resume, Mark done, Reopen for an action; Start progress, Resolve, Reopen for an issue), each an icon and a word.
 */
export function StatusSheet({ visible, onClose, kind, current, onChoose, opener }: StatusSheetProps) {
  const targets = statusTargets(kind, current);
  const actions: ActionSheetAction[] = targets.map((status) => {
    const pill = pillOf(kind, status);
    return { label: pill.label, icon: pill.icon, onPress: () => onChoose(status) };
  });
  // update_action_status sends the inspector of the action's inspection a WhatsApp message when an action is completed: say so first.
  const message = kind === 'action' && targets.includes('completed') ? 'Move it to one of these. Completed also sends a WhatsApp message to the inspector of the inspection it came from.' : 'Move it to:';
  // The kit's action sheet takes no test id; its rows are found by their words.
  return <ActionSheet visible={visible} onClose={onClose} title="Change status" message={message} actions={actions} opener={opener} />;
}

export interface ResolveSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Resolves the issue. Answers true when the server did. */
  onResolve: (note: string) => Promise<boolean>;
  opener?: SheetProps['opener'];
  testID?: string;
}

/**
 * Resolve an issue, with an optional note. The website's `resolve_issue` takes only the id, so a note cannot be stored on the issue:
 * it is sent as the last comment of the issue before the issue is resolved (the form says so).
 */
export function ResolveSheet({ visible, onClose, onResolve, opener, testID = 'audit-resolve' }: ResolveSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Resolve this issue?" subtitle="It is marked as resolved from now on." detents={['fit']} opener={opener}>
      {visible ? <ResolveForm onResolve={onResolve} onClose={onClose} testID={testID} /> : null}
    </Sheet>
  );
}

function ResolveForm({ onResolve, onClose, testID }: { onResolve: ResolveSheetProps['onResolve']; onClose: () => void; testID: string }) {
  const { space } = useTheme();
  const online = useIsOnline();
  const sending = useRef(false);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState('');

  /** One request at a time: a second press while the first is out sends nothing. */
  const resolve = async () => {
    if (sending.current) return;
    sending.current = true;
    setWorking(true);
    try {
      if (await onResolve(note.trim())) onClose();
    } finally {
      sending.current = false;
      setWorking(false);
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <TextArea
        testID={`${testID}-note`}
        label="Resolution note (optional)"
        hint="The note is kept as a comment on the issue."
        value={note}
        onChange={setNote}
        placeholder="How was it sorted out?"
        maxLength={COMMENT_MAX}
        minHeight={96}
      />
      {!online ? (
        <Text role="caption" tone="muted">
          Needs a connection.
        </Text>
      ) : null}
      <Button testID={`${testID}-confirm`} label="Resolve" icon="check-circle" block loading={working} loadingLabel="Resolving..." disabled={!online || working} onPress={() => void resolve()} />
    </View>
  );
}

export interface Choice {
  id: number | null;
  label: string;
  /** A second line: a department, the status of an issue. */
  detail?: string | null;
}

export interface ChoiceListProps {
  /** The whole list; the search runs on the phone. A choice whose id is null ("None") stays on top, whatever is typed. */
  choices: readonly Choice[];
  /** The id that is chosen now, or null for the "None" row. */
  chosen: number | null;
  onChoose: (choice: Choice) => void;
  searchPlaceholder: string;
  /** What a screen reader calls the group ("Location", "Linked issue"). */
  accessibilityLabel: string;
  testID: string;
}

/**
 * A long list of choices with a search field above it (places, issues), shown as a step of the form's own sheet, like the core's New
 * inspection sheet chooses a place: each row is a radio with a tick when it is the chosen one, and choosing returns to the form.
 */
export function ChoiceList({ choices, chosen, onChoose, searchPlaceholder, accessibilityLabel, testID }: ChoiceListProps) {
  const { space } = useTheme();
  const [text, setText] = useState('');
  const needle = text.trim().toLowerCase();
  const none = choices.filter((choice) => choice.id === null);
  const found = choices.filter((choice) => choice.id !== null && `${choice.label} ${choice.detail ?? ''}`.toLowerCase().includes(needle));
  const shown = [...none, ...found];
  return (
    <View testID={testID} style={{ gap: space.md }}>
      <SearchField testID={`${testID}-search`} value={text} onChange={setText} placeholder={searchPlaceholder} accessibilityLabel={searchPlaceholder} autoCapitalize="none" autoCorrect={false} />
      {shown.length === none.length && needle !== '' ? (
        <Text testID={`${testID}-none`} tone="muted">
          Nothing matches.
        </Text>
      ) : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
        <Card>
          {shown.map((choice) => {
            const checked = choice.id === chosen;
            return (
              <Row
                key={String(choice.id)}
                testID={`${testID}-option-${choice.id ?? 'none'}`}
                title={choice.label}
                subtitle={choice.detail ?? undefined}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                trailing={checked ? <Icon name="check-circle" size={20} /> : undefined}
                chevron={false}
                onPress={() => onChoose(choice)}
              />
            );
          })}
        </Card>
      </View>
    </View>
  );
}
