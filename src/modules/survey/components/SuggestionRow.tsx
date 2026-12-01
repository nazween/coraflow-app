import React from 'react';
import { View } from 'react-native';

import { Pill, Text, useTheme } from '@/ui';

import { languageLabel } from '../format';
import { directionOf } from '../rtl';
import type { Suggestion } from '../schemas';

export interface SuggestionRowProps {
  suggestion: Suggestion;
  /** The round's language names (`{en: 'English', ...}`), for the Pill. */
  languages: Readonly<Record<string, string>>;
  testID?: string;
  /** Read by the Card, which draws the line between two rows. */
  separatorInset?: number;
}

/**
 * One free-text answer: what the person wrote, the department it came from, and a Pill with the language they answered in.
 * A text that holds Thaana letters (Dhivehi) is laid out right to left, the whole row, so the words, their alignment and the
 * Pill all follow the direction of the script. The text is shown as written and is never edited, cut or translated.
 */
export function SuggestionRow({ suggestion, languages, testID = 'suggestion-row' }: SuggestionRowProps) {
  const { space } = useTheme();
  const direction = directionOf(suggestion.text);
  const language = languageLabel(suggestion.language, languages);

  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${suggestion.text}. ${suggestion.department ? `${suggestion.department}, ` : ''}${language}`}
      style={{ direction, gap: space.sm, paddingVertical: space.md, paddingHorizontal: space.lg }}
    >
      <Text
        role="body"
        testID={`${testID}-text`}
        style={{ writingDirection: direction, textAlign: direction === 'rtl' ? 'right' : 'left' }}
      >
        {suggestion.text}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Pill testID={`${testID}-language`} label={language} icon="msg" tone="sky" />
        {suggestion.department ? (
          <Text role="caption" tone="muted">
            {suggestion.department}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
