import React, { useRef } from 'react';
import { View } from 'react-native';

import { Button, Pill, Text, useTheme, type SheetProps } from '@/ui';

import { actionLabel, diffLines, whoLine, type DiffContext } from '../format';
import type { AuditEntry } from '../schemas';

export interface AuditEntryCardProps {
  entry: AuditEntry;
  context: DiffContext;
  /** Revert is offered only on an entry the server says is revertible. */
  onRevert: (entry: AuditEntry, opener: SheetProps['opener']) => void;
  /** No connection, or another write is out. */
  disabled?: boolean;
}

/**
 * One line of the change log: what was done, to what, by whom and when, what changed (before and after, field by field), the
 * reason when there is one, and "Revert" when the server says the change can be undone. An undone change says so in words.
 */
export function AuditEntryCard({ entry, context, onRevert, disabled = false }: AuditEntryCardProps) {
  const { space } = useTheme();
  const ref = useRef<View>(null);
  const lines = diffLines(entry, context);
  const canRevert = entry.revertible && !entry.reverted;
  const subject = (entry.subject ?? '').trim();

  return (
    <View testID={`league-audit-${entry.id}`} style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Text role="callout" style={{ flexShrink: 1 }} testID={`league-audit-${entry.id}-action`}>
          {actionLabel(entry.action)}
        </Text>
        {entry.reverted ? <Pill label="Undone" icon="undo" tone="grey" testID={`league-audit-${entry.id}-undone`} /> : null}
      </View>

      {subject !== '' ? (
        <Text role="subhead" tone="lagoon">
          {subject}
        </Text>
      ) : null}

      <Text role="caption" tone="muted" testID={`league-audit-${entry.id}-who`}>
        {[whoLine(entry), entry.at_label ?? ''].filter((part) => part !== '').join(' · ')}
      </Text>

      {lines.length > 0 ? (
        <View style={{ gap: space.xs }} testID={`league-audit-${entry.id}-changes`}>
          {lines.map((line) => (
            <Text key={line.label} role="caption">
              {`${line.label}: ${line.before} to ${line.after}`}
            </Text>
          ))}
        </View>
      ) : null}

      {entry.reason ? (
        <Text role="caption" tone="muted" testID={`league-audit-${entry.id}-reason`}>
          {`Reason: ${entry.reason}`}
        </Text>
      ) : null}

      {canRevert ? (
        <Button
          ref={ref}
          testID={`league-audit-${entry.id}-revert`}
          label="Revert"
          accessibilityLabel={subject !== '' ? `Revert ${subject}` : 'Revert this change'}
          variant="tinted"
          size="sm"
          icon="undo"
          disabled={disabled}
          onPress={() => onRevert(entry, ref)}
          style={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </View>
  );
}
