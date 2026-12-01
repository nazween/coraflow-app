import React from 'react';
import { View } from 'react-native';

import { Button, Card, Row, Sheet, Text, useTheme } from '@/ui';

import { rangeText, resultSentence, skippedLine } from '../format';
import type { OnBehalfResult } from '../types';

export interface ResultSheetProps {
  visible: boolean;
  result: OnBehalfResult | null;
  /** The names the person chose, by lower-case staff ID: a skipped person is named from here. */
  names: ReadonlyMap<string, string>;
  /** Done, or the sheet was dismissed. */
  onDone: () => void;
}

/**
 * What an on-behalf request did: "2 passes created. 1 skipped: already has a pass waiting." and, under it, who got a pass and who
 * was left out and why. The server decides each person on their own, so a request can be partly done.
 */
export function ResultSheet({ visible, result, names, onDone }: ResultSheetProps) {
  const { space } = useTheme();
  const made = result?.created.length ?? 0;
  return (
    <Sheet
      visible={visible && result !== null}
      onClose={onDone}
      title={made > 0 ? 'Request sent' : 'Nothing was created'}
      subtitle={result ? resultSentence(result) : undefined}
      detents={['fit', 'large']}
    >
      {result ? (
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {result.created.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <Text role="subhead" tone="muted">
                Passes created
              </Text>
              <Card>
                {result.created.map((pass) => (
                  <Row key={pass.id} testID={`exit-pass-result-created-${pass.id}`} icon="check" iconTone="teal" title={pass.person.name || pass.person.staff_id} subtitle={rangeText(pass)} />
                ))}
              </Card>
            </View>
          ) : null}
          {result.skipped.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <Text role="subhead" tone="muted">
                Left out
              </Text>
              <Card>
                {result.skipped.map((skip) => (
                  <Row key={skip.staff_id} testID={`exit-pass-result-skipped-${skip.staff_id}`} icon="alert" iconTone="sand" title={skippedLine(skip, names)} />
                ))}
              </Card>
            </View>
          ) : null}
          <Button testID="exit-pass-result-done" label="Done" block onPress={onDone} />
        </View>
      ) : null}
    </Sheet>
  );
}
