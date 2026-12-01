import React from 'react';
import { View } from 'react-native';

import { FactsCard, type Fact } from '@/features/workflow';
import { Pill, Text, useTheme } from '@/ui';

import type { Sheet } from '../../schemas';
import { periodTitle, sheetLook, signedLine, submittedLine, type StatusLook } from '../format';

export interface StatusPillProps {
  look: StatusLook;
  testID?: string;
}

/** The status of a sheet: an icon and a word, never a colour alone. */
export function SheetStatusPill({ look, testID = 'attendance-status' }: StatusPillProps) {
  return <Pill testID={testID} icon={look.icon} label={look.label} tone={look.tone} />;
}

/** "21/11/2026 to 20/12/2026", as the website's header writes the period. */
function periodDates(period: { start: string; end: string }): string {
  const day = (ymd: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : ymd;
  };
  return `${day(period.start)} to ${day(period.end)}`;
}

export interface SheetHeaderProps {
  sheet: Sheet;
  testID?: string;
}

/**
 * The sheet's header (a card): the period and the status, then the name, designation, department and dates as they are printed, and
 * when it was submitted (while it is with the HOD) or signed (once approved). Read only; the owner's edit controls are on the cards below it.
 */
export function SheetHeader({ sheet, testID = 'attendance-sheet-header' }: SheetHeaderProps) {
  const { space } = useTheme();
  const facts: Fact[] = [
    { key: 'name', label: 'Name', value: sheet.name || '–' },
    { key: 'designation', label: 'Designation', value: sheet.position || '–' },
    { key: 'department', label: 'Department', value: sheet.department || '–' },
    { key: 'period', label: 'Period', value: periodDates(sheet.period) },
  ];
  // As the website's header: "Submitted ..." only while the sheet is with the HOD (the server keeps submitted_at after a withdraw, a
  // send-back or an HR return, so a draft must not say it), and "Signed by ..." once it is approved.
  const line = sheet.status === 'submitted' ? submittedLine(sheet) : sheet.status === 'approved' ? signedLine(sheet) : '';
  const lines = line === '' ? [] : [line];
  return (
    <View testID={testID} style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text role="caption" tone="muted">
            Attendance sheet
          </Text>
          <Text role="title2" tone="lagoon" accessibilityRole="header">
            {periodTitle(sheet.period)}
          </Text>
        </View>
        <SheetStatusPill look={sheetLook(sheet)} />
      </View>
      <FactsCard facts={facts} style={{ marginHorizontal: 0, marginBottom: 0 }} />
      {lines.map((line) => (
        <Text key={line} role="caption" tone="muted" testID="attendance-sheet-when">
          {line}
        </Text>
      ))}
    </View>
  );
}
