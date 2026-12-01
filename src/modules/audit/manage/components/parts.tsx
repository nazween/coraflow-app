/**
 * Shared pieces of the schedule, asset and training screens (task C-APP-AUD-06).
 * Delete uses `x`: the icon set has no trash glyph.
 */
import React, { useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Icon,
  OfflineBanner,
  Pill,
  Row,
  SearchField,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
  type IconName,
  type SheetProps,
} from '@/ui';

import { AUDIT_MODULE } from '../../api';
import { isForbiddenError } from '../../core/hooks';
import type { StatusPill } from '../format';

/** The fields of a form, one under the other. */
export function FormBody({ children, testID }: { children: ReactNode; testID: string }) {
  const { space } = useTheme();
  return (
    <View testID={testID} style={{ gap: space.md }}>
      {children}
    </View>
  );
}

export interface SaveButtonProps {
  label: string;
  working: boolean;
  onPress: () => void;
  testID: string;
}

/** Save. Offline it is off: these writes are never queued. */
export function SaveButton({ label, working, onPress, testID }: SaveButtonProps) {
  const online = useIsOnline();
  return (
    <>
      {!online ? (
        <Text role="caption" tone="muted" testID={`${testID}-offline`}>
          Needs a connection. This can only be saved while you are online.
        </Text>
      ) : null}
      <Button testID={testID} label={label} block loading={working} loadingLabel="Saving..." disabled={!online || working} onPress={onPress} />
    </>
  );
}

/** A sentence under a choice that failed validation or a 422. */
export function FieldError({ message, testID }: { message?: string; testID: string }) {
  if (!message) return null;
  return (
    <Text role="caption" tone="danger" testID={testID}>
      {message}
    </Text>
  );
}

/** Destructive delete. The confirm sheet is the caller's. The icon is `x` (no trash glyph). */
export function DeleteButton({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return <Button variant="danger" label={label} icon="x" block onPress={onPress} testID={testID} />;
}

/** The offline banner, with how many audit changes are waiting. Hidden while online. */
export function OfflineNote() {
  const online = useIsOnline();
  const { pending } = useOutbox(AUDIT_MODULE);
  if (online) return null;
  return <OfflineBanner testID="audit-offline" status="offline" pendingCount={pending} />;
}

export interface LoadedProps {
  rows: readonly unknown[] | undefined;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
  emptyTitle: string;
  emptyMessage?: string;
  errorTitle: string;
  testID: string;
  children: ReactNode;
}

/** Skeleton, error, empty or the rows. A list that already has rows is left as it is while it reads again. */
export function Loaded({ rows, isError, error, onRetry, retrying = false, emptyTitle, emptyMessage, errorTitle, testID, children }: LoadedProps) {
  if (rows === undefined && isError) {
    if (isForbiddenError(error)) return <ForbiddenState testID={`${testID}-forbidden`} />;
    return <ErrorState testID={`${testID}-error`} title={errorTitle} error={error as ErrorLike} onRetry={onRetry} retrying={retrying} />;
  }
  if (rows === undefined) {
    return <SkeletonRow testID={`${testID}-loading`} count={4} leading="square" lines={2} card accessibilityLabel="Loading" />;
  }
  if (rows.length === 0) return <EmptyState testID={`${testID}-empty`} title={emptyTitle} message={emptyMessage} icon="search" />;
  return <Card testID={`${testID}-rows`}>{children}</Card>;
}

export interface RecordRowProps {
  testID: string;
  icon: IconName;
  title: string;
  subtitle: string;
  pills: readonly StatusPill[];
  /** Gets the row itself, so a sheet opened from it can hand focus back to the row when it closes. */
  onPress?: (opener: SheetProps['opener']) => void;
  hint?: string;
}

/** One list row: title, the facts, and a status pill (icon and word) for each mark. */
export function RecordRow({ testID, icon, title, subtitle, pills, onPress, hint }: RecordRowProps) {
  const label = [title, ...pills.map((pill) => pill.label), subtitle].filter((part) => part !== '').join(', ');
  const ref = useRef<View>(null);
  return (
    <Row
      ref={ref}
      testID={testID}
      icon={icon}
      title={title}
      subtitle={subtitle}
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress ? () => onPress(ref) : undefined}
      trailing={
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          {pills.map((pill) => (
            <Pill key={pill.label} testID={`${testID}-${pill.label}`} label={pill.label} icon={pill.icon} tone={pill.tone} style={{ alignSelf: 'flex-end' }} />
          ))}
        </View>
      }
    />
  );
}

export interface Choice {
  id: number | null;
  label: string;
}

export interface ChoiceListProps {
  choices: readonly Choice[];
  chosen: number | null;
  onChoose: (choice: Choice) => void;
  searchPlaceholder: string;
  accessibilityLabel: string;
  testID: string;
}

/** A searched list of choices inside the form sheet. The "None" row stays on top. Choosing returns to the form. */
export function ChoiceList({ choices, chosen, onChoose, searchPlaceholder, accessibilityLabel, testID }: ChoiceListProps) {
  const { space } = useTheme();
  const [text, setText] = useState('');
  const needle = text.trim().toLowerCase();
  const none = choices.filter((choice) => choice.id === null);
  const found = choices.filter((choice) => choice.id !== null && choice.label.toLowerCase().includes(needle));
  const shown = [...none, ...found];
  return (
    <View testID={testID} style={{ gap: space.md }}>
      <SearchField testID={`${testID}-search`} value={text} onChange={setText} placeholder={searchPlaceholder} accessibilityLabel={searchPlaceholder} autoCapitalize="none" autoCorrect={false} />
      {needle !== '' && found.length === 0 ? (
        <Text testID={`${testID}-none`} tone="muted">
          Nothing matches.
        </Text>
      ) : null}
      {choices.length === 0 && needle === '' ? (
        <Text testID={`${testID}-empty`} tone="muted">
          Nothing to choose yet.
        </Text>
      ) : shown.length > 0 ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
          <Card>
            {shown.map((choice) => {
              const checked = choice.id === chosen;
              return (
                <Row
                  key={String(choice.id)}
                  testID={`${testID}-option-${choice.id ?? 'none'}`}
                  title={choice.label}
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
      ) : null}
    </View>
  );
}
