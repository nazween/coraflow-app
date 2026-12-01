import React from 'react';
import { View } from 'react-native';

import { Button, Card, Row, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { isEmptySummary, summaryLine } from '../format';
import type { ImportSummary } from '../types';

export interface ImportSummarySheetProps {
  visible: boolean;
  /** Set `visible` to false here. It runs when the person presses Done and when they dismiss the sheet. */
  onClose: () => void;
  summary: ImportSummary | null;
  /** The headline. Default "People file read". */
  title?: string;
  opener?: SheetProps['opener'];
  testID?: string;
}

/** How many IDs the sheet lists before it says how many more there are. */
export const LIST_LIMIT = 50;

/**
 * What a people file did: how many people were added, were there already, were not found, or were skipped because the trip is
 * full, and the list of IDs nobody was found for (so the manager can look at the file). Shown after "Import from a file" and
 * after a trip was created with a file.
 */
export function ImportSummarySheet({ visible, onClose, summary, title = 'People file read', opener, testID = 'trip-import-summary' }: ImportSummarySheetProps) {
  const { space } = useTheme();
  return (
    <Sheet visible={visible && summary !== null} onClose={onClose} title={title} subtitle={summary ? summaryLine(summary) : undefined} detents={['fit', 'large']} opener={opener}>
      {summary ? (
        <View testID={testID} style={{ gap: space.md }}>
          {isEmptySummary(summary) ? (
            <Text role="subhead" tone="muted" testID={`${testID}-empty`}>
              No staff IDs were found in the file. Put one staff ID on each line, in the first column.
            </Text>
          ) : null}
          <Card>
            <Row testID={`${testID}-added`} icon="check" iconTone="teal" title="Added" value={String(summary.added)} chevron={false} />
            <Row testID={`${testID}-duplicates`} icon="people" iconTone="sky" title="Already on the trip" value={String(summary.duplicates)} chevron={false} />
            <Row testID={`${testID}-skipped`} icon="lock" iconTone="sand" title="Skipped because the trip is full" value={String(summary.skipped_full)} chevron={false} />
            <Row testID={`${testID}-unmatched`} icon="x" iconTone="fill" title="Not found" value={String(summary.unmatched)} chevron={false} />
          </Card>
          {summary.unmatched_list.length > 0 ? (
            <View style={{ gap: space.xs }} testID={`${testID}-unmatched-list`}>
              <Text role="subhead" accessibilityRole="header">
                IDs that were not found
              </Text>
              {summary.unmatched_list.slice(0, LIST_LIMIT).map((entry, index) => (
                <Text key={`${entry}-${index}`} role="caption" tone="muted">
                  {entry}
                </Text>
              ))}
              {summary.unmatched_list.length > LIST_LIMIT ? (
                <Text role="caption" tone="muted">{`and ${summary.unmatched_list.length - LIST_LIMIT} more`}</Text>
              ) : null}
            </View>
          ) : null}
          <Button testID={`${testID}-done`} label="Done" block onPress={onClose} />
        </View>
      ) : null}
    </Sheet>
  );
}
