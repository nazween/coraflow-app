import React from 'react';
import { View } from 'react-native';

import { Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { answersLabel, formatAverage, sectionAverageFor } from '../format';
import type { ResultQuestion, ResultSection, SurveyResults } from '../schemas';

import { Distribution } from './Distribution';
import { ScoreBar } from './ScoreBar';

export interface SectionSheetProps {
  visible: boolean;
  /** The section whose questions are shown, or null while the sheet is closed. */
  section: ResultSection | null;
  /** Every question of the results; the sheet picks the ones of the section. */
  questions: readonly ResultQuestion[];
  /** The department links of the results, for the "By department" list. */
  links: SurveyResults['links'];
  opener?: SheetProps['opener'];
  onClose: () => void;
}

/**
 * The questions of one section: each with its text, its average as a bar and a number, and how many people gave each score
 * from 5 down to 1 (five bars, each with its count). Under them, the section's average for every department link. An
 * average is a dash when nobody answered. The numbers are always written; the bars are plain Views.
 */
export function SectionSheet({ visible, section, questions, links, opener, onClose }: SectionSheetProps) {
  const { space } = useTheme();
  const own = section ? questions.filter((question) => question.section === section.key) : [];

  return (
    <Sheet
      visible={visible && section !== null}
      onClose={onClose}
      title={section?.title || 'Section'}
      subtitle={section ? `Average ${formatAverage(section.overall)} out of 5` : undefined}
      detents={['large']}
      opener={opener}
    >
      {section ? (
        <View testID="section-sheet" style={{ gap: space.xl }}>
          {own.length === 0 ? (
            <Text role="subhead" tone="muted">
              This section has no scored questions.
            </Text>
          ) : (
            own.map((question) => (
              <View key={question.key} testID={`question-${question.key}`} style={{ gap: space.sm }}>
                <Text role="callout">{question.text || question.key}</Text>
                <Text role="caption" tone="muted" tabular>
                  {answersLabel(question.answered)}
                </Text>
                <ScoreBar testID={`question-bar-${question.key}`} label={question.text || question.key} average={question.avg} />
                <Distribution testID={`question-dist-${question.key}`} label={question.text || question.key} counts={question.counts} />
              </View>
            ))
          )}

          {links.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <Text role="subhead" tone="lagoon" accessibilityRole="header">
                By department
              </Text>
              {links.map((link) => (
                <View key={link.id} style={{ gap: space.xs }}>
                  <Text role="caption" tone="muted">
                    {link.name}
                  </Text>
                  <ScoreBar
                    testID={`section-link-bar-${link.id}`}
                    label={`${section.title}, ${link.name}`}
                    average={sectionAverageFor(section, link.id)}
                  />
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}
