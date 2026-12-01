import React from 'react';
import { View } from 'react-native';

import { Card, Row, Text, useTheme } from '@/ui';

import type { ImportFailure } from '../types';

/** A file can have hundreds of bad rows; the list shows this many and says how many more there are. */
export const MAX_FAILURES_SHOWN = 100;

export interface FailureListProps {
  failures: readonly ImportFailure[];
  testID?: string;
}

/** The first line of a failure: "Row 3", or "A row" when the server named none. */
export function failureTitle(failure: ImportFailure): string {
  return failure.row > 0 ? `Row ${failure.row}` : 'A row';
}

/** What the server said about the row, in its own words. */
export function failureMessage(failure: ImportFailure): string {
  const lines = failure.errors.filter((line) => line.trim() !== '');
  return lines.length > 0 ? lines.join(' ') : 'This row could not be imported.';
}

/** What a screen reader says for a failure: "Row 3, column date: The date does not match the format Y-m-d." */
export function failureSpoken(failure: ImportFailure): string {
  const column = failure.attribute.trim() === '' ? '' : `, column ${failure.attribute.trim()}`;
  return `${failureTitle(failure)}${column}: ${failureMessage(failure)}`;
}

/**
 * The rows of an import that failed: the spreadsheet row (the header is row 1), the column and the server's sentence. The rows that
 * passed were saved; these are the ones to fix.
 */
export function FailureList({ failures, testID = 'failure-list' }: FailureListProps) {
  const { space } = useTheme();
  if (failures.length === 0) return null;
  const shown = failures.slice(0, MAX_FAILURES_SHOWN);
  const hidden = failures.length - shown.length;
  return (
    <View testID={testID} style={{ gap: space.sm }}>
      <Card separatorInset={16}>
        {shown.map((failure, index) => (
          <Row
            key={`${failure.row}-${failure.attribute}-${index}`}
            testID={`${testID}-row-${index}`}
            title={failureTitle(failure)}
            subtitle={failureMessage(failure)}
            value={failure.attribute.trim() === '' ? undefined : failure.attribute.trim()}
            icon="alert"
            iconTone="sand"
            chevron={false}
            accessibilityRole="text"
            accessibilityLabel={failureSpoken(failure)}
          />
        ))}
      </Card>
      {hidden > 0 ? (
        <Text role="subhead" tone="muted" testID={`${testID}-more`}>
          {`Showing the first ${shown.length} of ${failures.length} problems.`}
        </Text>
      ) : null}
    </View>
  );
}
