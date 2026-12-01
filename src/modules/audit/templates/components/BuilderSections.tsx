/**
 * The sections of a template in the builder (task C-APP-AUD-04), and the questions inside each one.
 *
 * A section is one card: its header with the grip, the name written in place and a More actions button, then its questions as rows in the
 * same card, then Add question. Both lists are `ReorderList`s: a grip and a long press move a section or a question, and the same moves
 * are in each More actions menu and in the actions of a screen reader. A section or a question the server refused is outlined and says so;
 * a question with a problem the app found before sending is outlined with that problem's own sentence.
 *
 * As an outline (`readOnly`) there are no grips, no buttons and no inputs: only the names, the questions and what marks them.
 */
import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, GlassButton, Icon, PressableScale, Text, useTheme, type SheetProps } from '@/ui';

import type { RefusalTargets } from '../builder/payload';
import { sectionStandIn, type BuilderQuestion, type BuilderSection as SectionModel, type BuilderState } from '../builder/types';
import { RefusedMark, SectionNameInput } from './BuilderParts';
import { QuestionRow } from './QuestionRow';
import { ReorderList } from './ReorderList';

export interface BuilderActions {
  sectionName(key: string, name: string): void;
  /** The section is dropped on, or moved to, another place. */
  moveSection(key: string, toIndex: number): void;
  sectionMenu(sectionKey: string, opener: SheetProps['opener']): void;
  addSection(): void;
  /** Opens the question sheet of one question. */
  openQuestion(sectionKey: string, questionKey: string, opener: SheetProps['opener']): void;
  /** The question is dropped on, or moved to, another place in its section. */
  moveQuestion(sectionKey: string, questionKey: string, toIndex: number): void;
  questionMenu(sectionKey: string, questionKey: string, opener: SheetProps['opener']): void;
  addQuestion(sectionKey: string): void;
}

export interface BuilderSectionsProps {
  state: BuilderState;
  readOnly: boolean;
  /** The sections and questions a refusal named. */
  marked: RefusalTargets;
  /** The problems the app found before sending, by question key: the sentence shown at the question. */
  problems?: Readonly<Record<string, string>>;
  onDragChange: (dragging: boolean) => void;
  actions: BuilderActions;
}

const NO_PROBLEMS: Readonly<Record<string, string>> = {};

/** A row that adds something: a plus and its words, in sky ink. */
export function AddRow({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  const { color, space } = useTheme();
  return (
    <PressableScale testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: space.hit, paddingHorizontal: space.lg }}>
      <Icon name="plus" size={20} color={color.skyInk} strokeWidth="strong" />
      <Text role="subhead" tone="skyInk">
        {label}
      </Text>
    </PressableScale>
  );
}

interface SectionCardProps {
  section: SectionModel;
  state: BuilderState;
  position: number;
  grip: React.ReactNode;
  readOnly: boolean;
  marked: RefusalTargets;
  problems: Readonly<Record<string, string>>;
  onDragChange: (dragging: boolean) => void;
  actions: BuilderActions;
}

function SectionCard({ section, state, position, grip, readOnly, marked, problems, onDragChange, actions }: SectionCardProps) {
  const { color, space } = useTheme();
  const moreRef = useRef<View>(null);
  const refused = marked.sections.includes(section.key);
  const name = section.name.trim() === '' ? sectionStandIn(position) : section.name.trim();
  const canMoveUp = !readOnly && position > 0;
  const canMoveDown = !readOnly && position < state.sections.length - 1;
  const questions = section.questions;

  return (
    <View>
      <Card testID={`audit-builder-section-${section.key}`} separatorInset={space.lg} style={refused ? { borderWidth: 1.5, borderColor: color.danger } : null}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.xs, paddingRight: space.sm }}>
          {grip}
          {readOnly ? (
            <Text role="section" style={{ flex: 1, minHeight: space.hit, paddingVertical: space.xs }}>
              {name}
            </Text>
          ) : (
            <SectionNameInput
              sectionKey={section.key}
              value={section.name}
              onChange={(next) => actions.sectionName(section.key, next)}
              onAction={(direction) => actions.moveSection(section.key, position + (direction === 'moveUp' ? -1 : 1))}
              canMoveUp={canMoveUp}
              canMoveDown={canMoveDown}
            />
          )}
          {!readOnly ? <GlassButton ref={moreRef} testID={`audit-builder-section-more-${section.key}`} icon="menu" accessibilityLabel={`More actions for section ${name}`} onPress={() => actions.sectionMenu(section.key, moreRef)} /> : null}
        </View>
        {refused ? <RefusedMark testID={`audit-builder-section-refused-${section.key}`} /> : null}
        {questions.length > 0 ? (
          <View style={{ paddingVertical: space.xs }}>
            <ReorderList
              testID={`audit-builder-questions-${section.key}`}
              order={questions.map((question) => question.key)}
              enabled={!readOnly}
              onMove={(questionKey, to) => actions.moveQuestion(section.key, questionKey, to)}
              onDragChange={onDragChange}
            >
              {(questionKey, questionPosition, questionGrip) => {
                const question: BuilderQuestion | undefined = questions.find((entry) => entry.key === questionKey);
                if (question === undefined) return null;
                return (
                  <View>
                    {questionPosition > 0 ? <View style={{ height: StyleSheet.hairlineWidth, marginLeft: space.hit, backgroundColor: color.sep }} /> : null}
                    <QuestionRow
                      question={question}
                      grip={questionGrip}
                      refused={marked.questions.includes(question.key)}
                      problem={problems[question.key]}
                      canMoveUp={!readOnly && questionPosition > 0}
                      canMoveDown={!readOnly && questionPosition < questions.length - 1}
                      onAction={(direction) => actions.moveQuestion(section.key, question.key, questionPosition + (direction === 'moveUp' ? -1 : 1))}
                      onOpen={readOnly ? undefined : (opener) => actions.openQuestion(section.key, question.key, opener)}
                      onMore={readOnly ? undefined : (opener) => actions.questionMenu(section.key, question.key, opener)}
                    />
                  </View>
                );
              }}
            </ReorderList>
          </View>
        ) : (
          <Text role="caption" tone="muted" style={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
            No questions in this section yet.
          </Text>
        )}
        {!readOnly ? <AddRow testID={`audit-builder-add-question-${section.key}`} label="Add question" onPress={() => actions.addQuestion(section.key)} /> : null}
      </Card>
    </View>
  );
}

export function BuilderSections({ state, readOnly, marked, problems = NO_PROBLEMS, onDragChange, actions }: BuilderSectionsProps) {
  const { space } = useTheme();
  const byKey = new Map(state.sections.map((section) => [section.key, section]));
  return (
    <>
      <ReorderList testID="audit-builder-sections" order={state.sections.map((section) => section.key)} enabled={!readOnly} onMove={actions.moveSection} onDragChange={onDragChange}>
        {(key, position, grip) => {
          const section = byKey.get(key);
          if (section === undefined) return null;
          return <SectionCard section={section} state={state} position={position} grip={grip} readOnly={readOnly} marked={marked} problems={problems} onDragChange={onDragChange} actions={actions} />;
        }}
      </ReorderList>
      {!readOnly ? (
        <View style={{ marginTop: space.md }}>
          <Button testID="audit-builder-add-section" label="Add section" icon="plus" variant="secondary" block onPress={actions.addSection} />
        </View>
      ) : null}
    </>
  );
}
