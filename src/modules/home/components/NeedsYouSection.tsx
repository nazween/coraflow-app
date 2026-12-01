import React from 'react';

import { Badge, Card, Group, IconCircle, Row, Section } from '@/ui';

import type { NeedsYouRow } from '../types';

export const NEEDS_YOU_TITLE = 'Needs you';
export const NOTHING_WAITING_TITLE = 'Nothing is waiting on you';
export const NOTHING_WAITING_HINT = 'New approvals show up here.';

export interface NeedsYouSectionProps {
  /** The rows whose module is installed. */
  rows: readonly NeedsYouRow[];
  /** The server's own `can_approve`: only a person who can approve has this section at all. */
  canApprove: boolean;
  /** How many rows the server sent, before the ones of modules that are not installed were left out. */
  serverRowCount: number;
  onOpen: (row: NeedsYouRow) => void;
}

/**
 * "Needs you": one row for each thing that waits on the person, with its count in a badge. With nothing waiting, a person
 * who can approve sees one quiet row that says so (a calm "nothing" is information); a person who cannot, such as an
 * Employee, sees no section. When the server listed rows but none of their modules is installed in this build, the section
 * is left out rather than claiming nothing is waiting.
 */
export function NeedsYouSection({ rows, canApprove, serverRowCount, onOpen }: NeedsYouSectionProps) {
  if (rows.length > 0) {
    return (
      <Group testID="home-needs-you">
        <Section title={NEEDS_YOU_TITLE}>
          <Card>
            {rows.map((row) => (
              <Row
                key={row.key || row.title}
                testID="needs-you-row"
                icon={row.icon}
                iconTone="sand"
                title={row.title}
                subtitle={row.subtitle ?? undefined}
                trailing={<Badge count={row.count} />}
                onPress={() => onOpen(row)}
              />
            ))}
          </Card>
        </Section>
      </Group>
    );
  }

  if (!canApprove || serverRowCount > 0) return null;

  return (
    <Group testID="home-needs-you">
      <Section title={NEEDS_YOU_TITLE}>
        <Card>
          <Row
            testID="needs-you-empty"
            leading={<IconCircle icon="check-circle" tone="teal" />}
            title={NOTHING_WAITING_TITLE}
            subtitle={NOTHING_WAITING_HINT}
            chevron={false}
          />
        </Card>
      </Section>
    </Group>
  );
}
