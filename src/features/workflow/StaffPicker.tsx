import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import {
  Avatar,
  Button,
  CheckRow,
  EmptyState,
  ErrorState,
  SearchField,
  Sheet,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import type { Person } from './types';

type OpenerRef = NonNullable<SheetProps['opener']>;

/** How long the person stops typing before the search runs. */
export const SEARCH_DEBOUNCE_MS = 300;

/** Looks people up. Pass `signal` on to the API client; a search that is no longer wanted is aborted. */
export type StaffSearch = (query: string, signal: AbortSignal) => Promise<readonly Person[]>;

export interface StaffPickerProps {
  visible: boolean;
  /**
   * The picker is finished: a person was chosen (single), Done was pressed (multi), or it was dismissed (swipe down, scrim,
   * Close, back). Set `visible` to false here. The callbacks below say which it was.
   */
  onClose: () => void;
  /** Finds people for what was typed. It also runs once, with an empty text, when the picker opens. */
  search: StaffSearch;
  /** `single` (the default) closes as soon as a person is tapped. `multi` keeps choosing and has a "Done (n)" button. */
  mode?: 'single' | 'multi';
  /** Single: the person was tapped (then `onClose` runs). */
  onPick?: (person: Person) => void;
  /** Multi: Done was pressed with these people (then `onClose` runs). */
  onDone?: (people: Person[]) => void;
  /** Who is chosen when the picker opens (multi), or the person shown as chosen (single). */
  selected?: readonly Person[];
  /** Multi: the most people that can be chosen. The other rows are disabled once it is reached. */
  max?: number;
  /** People the screen does not want offered (by `staff_id`): those already on the trip. */
  excludeStaffIds?: readonly string[];
  /** The headline. Default "Choose a person", or "Choose people" in multi mode. */
  title?: string;
  /** The line under the headline. */
  subtitle?: string;
  /** Default "Search by name or staff ID". */
  placeholder?: string;
  /** The search waits for this many characters. Default 0: an empty text searches too (the owner may answer suggestions). */
  minChars?: number;
  /** The control that opened the picker: screen reader focus goes back to it when it closes. */
  opener?: OpenerRef;
  testID?: string;
}

type Results =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; people: readonly Person[] }
  | { status: 'error'; error: unknown };

/** What a finished search said, and which search it was for. */
type Answer = { term: string; attempt: number } & ({ ok: true; people: readonly Person[] } | { ok: false; error: unknown });

function describe(person: Person): string | undefined {
  const parts = [person.department, person.position, person.staff_id].filter(
    (part): part is string => typeof part === 'string' && part.trim() !== '',
  );
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * A large sheet for choosing staff: a search field (the search runs 300 ms after the person stops typing), and the people
 * found as rows with a check box. `single` closes on a tap; `multi` keeps the choices, has "Done (n)" and an optional
 * maximum. It has its own loading, empty and error states, and every choice is announced to a screen reader ("Sample Person
 * chosen, 2 of 3"). The search function is yours, so the picker works for any list of people.
 *
 *     <StaffPicker visible={open} onClose={() => setOpen(false)} mode="multi" max={8}
 *       search={(q, signal) => api.get<Person[]>('/people', { query: { q }, signal }).then((r) => r.data)}
 *       selected={guests} onDone={setGuests} opener={addButton} />
 */
export function StaffPicker({
  visible,
  onClose,
  search,
  mode = 'single',
  onPick,
  onDone,
  selected,
  max,
  excludeStaffIds,
  title,
  subtitle,
  placeholder = 'Search by name or staff ID',
  minChars = 0,
  opener,
  testID = 'staff-picker',
}: StaffPickerProps) {
  const { space } = useTheme();
  const multi = mode === 'multi';
  const [text, setText] = useState('');
  // What the search runs for: the text, once the person has stopped typing.
  const [term, setTerm] = useState('');
  const [chosen, setChosen] = useState<Person[]>(() => (visible ? [...(selected ?? [])] : []));
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ search });
  useEffect(() => {
    latest.current = { search };
  });

  // Opening takes the choices the owner passed; closing forgets the text, so the next opening starts clean and searches at
  // once. (State adjusted while rendering, React's way to reset state when a value changes.)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setChosen([...(selected ?? [])]);
    } else {
      setText('');
      setTerm('');
    }
  }

  // The search term follows the text after 300 ms of quiet.
  useEffect(() => {
    if (!visible || text === term) return;
    const timer = setTimeout(() => setTerm(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [visible, text, term]);

  // The search. A newer one aborts the older, so an answer that arrives late never replaces a newer one. The answer is kept
  // with the term it is for, so "loading" is simply "no answer for this term yet".
  const tooShort = term.trim().length < minChars;
  useEffect(() => {
    if (!visible || tooShort) return;
    const controller = new AbortController();
    latest.current.search(term.trim(), controller.signal).then(
      (people) => {
        if (!controller.signal.aborted) setAnswer({ term, attempt, ok: true, people });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setAnswer({ term, attempt, ok: false, error });
      },
    );
    return () => controller.abort();
  }, [visible, term, tooShort, attempt]);

  const fresh = answer !== null && answer.term === term && answer.attempt === attempt ? answer : null;
  const results: Results = tooShort ? { status: 'idle' } : fresh === null ? { status: 'loading' } : fresh.ok ? { status: 'ready', people: fresh.people } : { status: 'error', error: fresh.error };

  const isChosen = (person: Person) => chosen.some((other) => other.staff_id === person.staff_id);
  const full = multi && max !== undefined && chosen.length >= max;

  const toggle = useCallback(
    (person: Person) => {
      if (!multi) {
        onPick?.(person);
        onClose();
        return;
      }
      const on = chosen.some((other) => other.staff_id === person.staff_id);
      if (!on && max !== undefined && chosen.length >= max) return;
      const next = on ? chosen.filter((other) => other.staff_id !== person.staff_id) : [...chosen, person];
      setChosen(next);
      const count = max !== undefined ? `${next.length} of ${max}` : String(next.length);
      void AccessibilityInfo.announceForAccessibility(on ? `${person.name} removed, ${count}` : `${person.name} chosen, ${count}`);
    },
    [multi, chosen, max, onPick, onClose],
  );

  const done = () => {
    onDone?.(chosen);
    onClose();
  };

  const hidden = new Set(excludeStaffIds ?? []);
  const people = results.status === 'ready' ? results.people.filter((person) => !hidden.has(person.staff_id)) : [];

  let body: React.ReactNode;
  switch (results.status) {
    case 'idle':
      body = (
        <Text role="subhead" tone="muted" testID={`${testID}-hint`}>
          {`Type at least ${minChars} ${minChars === 1 ? 'letter' : 'letters'} to search.`}
        </Text>
      );
      break;
    case 'loading':
      body = <SkeletonRow testID={`${testID}-loading`} count={4} leading="circle" />;
      break;
    case 'error':
      body = (
        <ErrorState
          testID={`${testID}-error`}
          title="Couldn't search"
          error={results.error as ErrorLike}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      );
      break;
    case 'ready':
      body =
        people.length === 0 ? (
          <EmptyState
            testID={`${testID}-empty`}
            icon="search"
            tone="fill"
            title="No one found"
            message="Try a different name or staff ID."
          />
        ) : (
          <View testID={`${testID}-results`}>
            {people.map((person) => {
              const on = isChosen(person);
              return (
                <CheckRow
                  key={person.staff_id || String(person.id)}
                  testID={`${testID}-row-${person.staff_id}`}
                  label={person.name}
                  description={describe(person)}
                  value={on}
                  disabled={full && !on}
                  leading={<Avatar name={person.name} uri={person.avatar_url} size={44} />}
                  onChange={() => toggle(person)}
                  style={{ paddingVertical: space.xs }}
                />
              );
            })}
          </View>
        );
      break;
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title ?? (multi ? 'Choose people' : 'Choose a person')}
      subtitle={subtitle}
      detents={['large']}
      opener={opener}
    >
      <View testID={testID} style={{ gap: space.md }}>
        <SearchField testID={`${testID}-search`} value={text} onChange={setText} placeholder={placeholder} autoCapitalize="none" autoCorrect={false} />
        {multi ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
            <Text role="subhead" tone="muted" style={{ flex: 1 }} accessibilityLiveRegion="polite">
              {max !== undefined ? `${chosen.length} of ${max} chosen` : `${chosen.length} chosen`}
            </Text>
            <Button testID={`${testID}-done`} size="sm" label={`Done (${chosen.length})`} onPress={done} />
          </View>
        ) : null}
        {full ? (
          <Text role="caption" tone="muted">
            {`You can choose up to ${max}.`}
          </Text>
        ) : null}
        {body}
      </View>
    </Sheet>
  );
}
