import React from 'react';
import { View } from 'react-native';

import { Banner, Card, Row, Section, Text, useTheme } from '@/ui';
import { todayYmd } from '@/features/datetime';

import type { Sheet } from '../../schemas';

import { DayRow } from './DayRow';
import { SheetHeader } from './SheetHeader';
import { SignatureCard } from './SignatureCard';
import { UsualTimesCard } from './UsualTimesCard';

export interface ReturnNoteProps {
  sheet: Pick<Sheet, 'return_note' | 'returned_by' | 'status' | 'can'>;
  testID?: string;
}

/** Who sent the sheet back and why, as a banner at the top of a returned draft. Nothing for a sheet with no note. */
export function ReturnNote({ sheet, testID = 'attendance-return-note' }: ReturnNoteProps) {
  if (!sheet.return_note || sheet.status !== 'draft') return null;
  const by = sheet.returned_by?.name;
  return (
    <Banner
      testID={testID}
      tone="warn"
      icon="undo"
      title={by ? `Sent back by ${by}` : 'Sent back'}
      message={sheet.can.edit ? `${sheet.return_note}\n\nCorrect the sheet, then submit it again.` : sheet.return_note}
    />
  );
}

export interface DaysCardProps {
  sheet: Sheet;
  /** Opens a day's editor: makes the rows buttons. Left out, the rows are plain content. */
  onOpenDay?: (date: string) => void;
  /** The server's complaint by day, the first sentence of each: marks the row. */
  problems?: Readonly<Record<string, string>>;
  /** Handed the view of each day row (and null when it goes), so the screen can send screen reader focus back to the row that opened the editor. */
  rowRef?: (date: string, node: View | null) => void;
  testID?: string;
}

/**
 * One compact row per day of the period: weekday and date, type, first in and last out, overtime and an "edited" mark.
 */
export function DaysCard({ sheet, onOpenDay, problems = {}, rowRef, testID = 'attendance-days' }: DaysCardProps) {
  const today = todayYmd();
  return (
    <Card testID={testID}>
      {sheet.rows.map((row) => (
        <DayRow
          key={row.date}
          ref={rowRef ? (node) => rowRef(row.date, node) : undefined}
          row={row}
          dayTypes={sheet.day_types}
          today={today}
          problem={problems[row.date]}
          onPress={onOpenDay}
          separatorInset={16}
        />
      ))}
    </Card>
  );
}

export interface TrailCardProps {
  trail: NonNullable<Sheet['trail']>;
  testID?: string;
}

/** "Who did what", seen by the portal Admin only. */
export function TrailCard({ trail, testID = 'attendance-trail' }: TrailCardProps) {
  const { space } = useTheme();
  if (trail.length === 0) {
    return (
      <Card padded testID={testID}>
        <Text role="subhead" tone="muted">
          Nothing recorded yet.
        </Text>
      </Card>
    );
  }
  return (
    <Card testID={testID}>
      {trail.map((entry, index) => (
        <Row key={`${entry.at ?? index}-${index}`} title={entry.text} subtitle={entry.at_label ?? undefined} />
      ))}
      <View style={{ height: space.xs }} />
    </Card>
  );
}

export interface SheetViewProps {
  sheet: Sheet;
  /** Show the signature pictures. Default true. */
  showSignatures?: boolean;
  testID?: string;
}

/**
 * A sheet as a read-only page: the header, the signatures, the usual times, one row per day and, for the portal Admin, who did what.
 * The review screens of an HOD and HR render this and add their own action bar. Nothing here can change the sheet.
 */
export function SheetView({ sheet, showSignatures = true, testID = 'attendance-sheet-view' }: SheetViewProps) {
  const { space } = useTheme();
  return (
    <View testID={testID} style={{ gap: space.lg }}>
      <SheetHeader sheet={sheet} />
      <ReturnNote sheet={sheet} />
      {showSignatures ? <SignatureCard sheet={{ ...sheet, can: { ...sheet.can, edit: false } }} /> : null}
      <Section title="Duty time">
        <UsualTimesCard usual={sheet.usual} />
      </Section>
      <Section title="Days">
        <DaysCard sheet={sheet} />
      </Section>
      {sheet.trail ? (
        <Section title="Who did what">
          <TrailCard trail={sheet.trail} />
        </Section>
      ) : null}
    </View>
  );
}
