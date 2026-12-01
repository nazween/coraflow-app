import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import {
  Avatar,
  Card,
  ErrorState,
  Row,
  SearchField,
  Sheet,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import { searchApprovers } from '../api';
import { approverSearchKey } from '../keys';
import { APPROVER_SEARCH_MIN, type Approver, type ApproverGroup } from '../schemas';

/** How long the field waits after the last key before it asks the server (the server also limits a search to 15 people). */
export const SEARCH_DEBOUNCE_MS = 300;

export const GROUP_TITLES: Record<ApproverGroup, string> = {
  purchasing: 'Purchasing and Store',
  finance: 'Finance',
};

export interface ApproverPickerProps {
  visible: boolean;
  /** Which step the person is added to; it names the sheet. */
  group: ApproverGroup;
  /** Staff IDs already on this step's list (any letter case): they show as added and cannot be picked twice. */
  taken: readonly string[];
  /** The control that opened the sheet; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  onClose: () => void;
  /** The person was chosen. The screen adds them to its draft and closes the sheet. */
  onPick: (person: Approver) => void;
}

/**
 * The "Add approver" sheet: a search field and the people it finds. The search starts at 2 characters (the server refuses a
 * shorter one) and waits for the typing to pause. A person who is on the list already shows "Added". It needs a connection:
 * offline it says so instead of searching.
 */
export function ApproverPicker({ visible, group, taken, opener, onClose, onPick }: ApproverPickerProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add approver"
      subtitle={`Who may approve gate passes at the ${GROUP_TITLES[group]} step. Search by name, staff ID or department.`}
      detents={['large']}
      opener={opener}
    >
      <PickerBody taken={taken} onPick={onPick} />
    </Sheet>
  );
}

function PickerBody({ taken, onPick }: { taken: readonly string[]; onPick: (person: Approver) => void }) {
  const { space } = useTheme();
  const online = useIsOnline();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');

  // The server sees the trimmed text once typing has paused.
  useEffect(() => {
    const handle = setTimeout(() => setTerm(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [text]);

  const ready = term.length >= APPROVER_SEARCH_MIN;
  const query = useApiQuery<Approver[], Record<string, unknown>, Approver[], Error>(
    approverSearchKey(term),
    async ({ signal }) => ({ data: await searchApprovers(term, signal) }),
    { enabled: ready && online, persist: false, select: (page) => page.data },
  );

  const takenIds = new Set(taken.map((id) => id.toLowerCase()));
  const typed = text.trim();

  let body: React.ReactNode;
  if (typed.length < APPROVER_SEARCH_MIN) {
    body = (
      <Text role="subhead" tone="muted" testID="approver-search-hint" style={{ marginHorizontal: space.xs }}>
        Type at least {APPROVER_SEARCH_MIN} characters to search.
      </Text>
    );
  } else if (!online && query.data === undefined) {
    body = (
      <Text role="subhead" tone="muted" testID="approver-search-offline" style={{ marginHorizontal: space.xs }}>
        Searching needs a connection.
      </Text>
    );
  } else if (query.isError) {
    body = (
      <ErrorState
        title="Couldn't search"
        error={query.error as ErrorLike}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
        testID="approver-search-error"
      />
    );
  } else if (!ready || query.data === undefined) {
    body = <SkeletonRow count={3} leading="circle" card />;
  } else if (query.data.length === 0) {
    body = (
      <Text role="subhead" tone="muted" testID="approver-search-empty" style={{ marginHorizontal: space.xs }}>
        {`No one matches "${term}".`}
      </Text>
    );
  } else {
    body = (
      <Card testID="approver-results" separatorInset={72}>
        {query.data.map((person) => {
          const added = takenIds.has(person.staff_id.toLowerCase());
          return (
            <Row
              key={person.staff_id}
              testID={`approver-result-${person.staff_id}`}
              leading={<Avatar name={person.name ?? person.staff_id} uri={person.avatar_url} />}
              title={person.name ?? person.staff_id}
              subtitle={personLine(person)}
              value={added ? 'Added' : undefined}
              disabled={added}
              onPress={() => onPick(person)}
              accessibilityHint={added ? 'Already on this list' : 'Adds this person'}
              separatorInset={72}
            />
          );
        })}
      </Card>
    );
  }

  return (
    <View style={{ gap: space.md }}>
      <SearchField
        testID="approver-search"
        value={text}
        onChange={setText}
        placeholder="Search people"
        accessibilityLabel="Search people"
        autoFocus
      />
      {body}
    </View>
  );
}

/** "TP9001 · Stores · Buyer": what tells two people with the same name apart. */
export function personLine(person: Pick<Approver, 'staff_id' | 'department' | 'position'>): string {
  return [person.staff_id, person.department, person.position].filter((part): part is string => !!part && part.trim() !== '').join(' · ');
}
