import React from 'react';

import { formatDate } from '@/lib/format';
import { Card, Group, Pill, Row, Section, type PillProps } from '@/ui';

import type { PinStateName } from './schemas';

export interface PinSectionProps {
  /** The server's word for the PIN. `unavailable` never gets here: the screen hides the section. */
  state: PinStateName;
  /** ISO 8601 with the offset, or null. */
  setAt: string | null;
  /** A write is running: the rows wait. */
  disabled: boolean;
  /** "Remove PIN" is running. */
  removing: boolean;
  onSet: () => void;
  onRemove: () => void;
}

/** What the person is told about the PIN, in words (the pill repeats it, and colour never carries it alone). */
export function pinSummary(state: PinStateName, setAt: string | null): string {
  switch (state) {
    case 'active': {
      const when = formatDate(setAt, { year: 'auto' });
      return when ? `On this phone · set ${when}` : 'On this phone';
    }
    case 'locked':
      return 'Locked after too many wrong tries. Set a new PIN to unlock it.';
    case 'reset':
      return 'Reset by an administrator. Set a new PIN.';
    default:
      return 'Sign in faster on this phone';
  }
}

/** The label of the action that sets the PIN. */
export function pinActionLabel(state: PinStateName): string {
  if (state === 'active') return 'Change PIN';
  if (state === 'locked' || state === 'reset') return 'Set a new PIN';
  return 'Set a PIN';
}

function pillOf(state: PinStateName): PillProps {
  switch (state) {
    case 'active':
      return { label: 'On', icon: 'check', tone: 'teal' };
    case 'locked':
      return { label: 'Locked', icon: 'lock', tone: 'danger' };
    case 'reset':
      return { label: 'Reset', icon: 'alert', tone: 'coral' };
    default:
      return { label: 'Not set', icon: 'minus', tone: 'grey' };
  }
}

/**
 * The PIN (PROF-08, PROF-09): its state, "Set a PIN" or "Change PIN", and "Remove PIN". The sheet that takes the digits is the
 * screen's (`PinSheet`); this part only draws the rows and says what was pressed.
 */
export function PinSection({ state, setAt, disabled, removing, onSet, onRemove }: PinSectionProps) {
  const pill = pillOf(state);
  return (
    <Group testID="security-pin" footer="Your password still works, with or without a PIN.">
      <Section title="PIN" variant="small">
        <Card>
          <Row
            testID="security-pin-status"
            icon="dialpad"
            title="PIN"
            subtitle={pinSummary(state, setAt)}
            trailing={<Pill label={pill.label} icon={pill.icon} tone={pill.tone} />}
            chevron={false}
          />
          <Row testID="security-pin-set" title={pinActionLabel(state)} onPress={onSet} disabled={disabled} />
          {state !== 'none' ? (
            <Row
              testID="security-pin-remove"
              title={removing ? 'Removing PIN…' : 'Remove PIN'}
              destructive
              chevron={false}
              onPress={onRemove}
              disabled={disabled}
            />
          ) : null}
        </Card>
      </Section>
    </Group>
  );
}
