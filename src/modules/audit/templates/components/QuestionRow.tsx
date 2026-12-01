/**
 * One question of a section in the builder (task C-APP-AUD-04): the grip, the icon of its type, its text, and under that the mark of a
 * required question and of one that flags a "No", then the name of the type. In the editor the row opens the question sheet and has a
 * More actions button; as an outline it is plain content that a screen reader reads in one sentence.
 */
import React, { useRef } from 'react';
import { View } from 'react-native';

import { GlassButton, IconCircle, Pill, PressableScale, Text, useTheme, type SheetProps } from '@/ui';

import { UNTITLED_QUESTION, typeDefOf, type BuilderQuestion } from '../builder/types';
import { PartMark, RefusedMark } from './BuilderParts';

export const REQUIRED = 'Required';
export const FLAGS_NO = 'Flags No';
const SHOWN_BY_RULE = 'shown by a rule';

/** What a screen reader says for one question. */
export function questionSpoken(question: BuilderQuestion): string {
  return [
    question.label.trim() === '' ? UNTITLED_QUESTION : question.label.trim(),
    typeDefOf(question.type).label,
    question.required ? REQUIRED : '',
    question.auto_fail ? FLAGS_NO : '',
    question.logic?.enabled === true ? 'Shown by a rule' : '',
    typeDefOf(question.type).choice ? `${String(responseCount(question))} responses` : '',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

/** How many responses a question with a list of them has. */
function responseCount(question: BuilderQuestion): number {
  const options: unknown = question.options?.options;
  return Array.isArray(options) ? options.length : question.type === 'yes_no_na' ? 3 : 0;
}

export interface QuestionRowProps {
  question: BuilderQuestion;
  /** The grip of the reorder list, when the question can be dragged. */
  grip?: React.ReactNode;
  /** The editor: opens the question sheet. It receives the row's own ref, to bring a screen reader back to it. */
  onOpen?: (opener: SheetProps['opener']) => void;
  /** The editor: More actions. It receives the row's own ref, to bring a screen reader back to it. */
  onMore?: (opener: SheetProps['opener']) => void;
  /** A refusal named this question. */
  refused?: boolean;
  /** A problem the app found before sending (for example "Give every response a name."), shown at the question in its own words. */
  problem?: string;
  /** A screen reader's own actions on the row (the rotor): reorder without the menu. */
  onAction?: (name: 'moveUp' | 'moveDown') => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}

export function QuestionRow({ question, grip, onOpen, onMore, refused = false, problem, onAction, canMoveUp = false, canMoveDown = false }: QuestionRowProps) {
  const { color, space } = useTheme();
  const rowRef = useRef<View>(null);
  const def = typeDefOf(question.type);
  const untitled = question.label.trim() === '';
  const name = untitled ? UNTITLED_QUESTION : question.label.trim();

  const actions = [...(canMoveUp ? [{ name: 'moveUp', label: 'Move question up' }] : []), ...(canMoveDown ? [{ name: 'moveDown', label: 'Move question down' }] : [])];

  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 }}>
      <IconCircle icon={def.icon} tone="sand" />
      <View style={{ flex: 1, gap: space.xs }}>
        <Text role="body" tone={untitled ? 'muted' : 'text'} testID={`audit-builder-question-text-${question.key}`}>
          {name}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          {question.required ? <Pill testID={`audit-builder-question-required-${question.key}`} tone="grey" icon="asterisk" label={REQUIRED} /> : null}
          {question.auto_fail ? <Pill testID={`audit-builder-question-flags-${question.key}`} tone="coral" icon="alert" label={FLAGS_NO} /> : null}
          <Text role="caption" tone="muted">
            {def.label}
            {question.logic?.enabled === true ? ` · ${SHOWN_BY_RULE}` : ''}
          </Text>
        </View>
      </View>
    </View>
  );

  return (
    <View testID={`audit-builder-question-${question.key}`} accessible={!onOpen} accessibilityLabel={onOpen ? undefined : questionSpoken(question)}>
    <View style={[{ flexDirection: 'row', alignItems: 'center', minHeight: space.rowMinHeight }, refused || problem !== undefined ? { borderWidth: 1.5, borderColor: color.danger, borderRadius: space.md } : null]}>
      {grip}
      {onOpen ? (
        <PressableScale
          ref={rowRef}
          testID={`audit-builder-question-open-${question.key}`}
          accessibilityRole="button"
          accessibilityLabel={questionSpoken(question)}
          accessibilityHint="Edits the question"
          accessibilityActions={onAction && actions.length > 0 ? actions : undefined}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'moveUp' || event.nativeEvent.actionName === 'moveDown') onAction?.(event.nativeEvent.actionName);
          }}
          onPress={() => onOpen(rowRef)}
          style={{ flex: 1, paddingVertical: space.sm }}
        >
          {body}
        </PressableScale>
      ) : (
        <View style={{ flex: 1, paddingVertical: space.sm }}>{body}</View>
      )}
      {onMore ? (
        <View style={{ paddingRight: space.xs }}>
          <GlassButton testID={`audit-builder-question-more-${question.key}`} icon="menu" accessibilityLabel={`More actions for ${name}`} onPress={() => onMore(rowRef)} />
        </View>
      ) : null}
    </View>
    {refused ? <RefusedMark testID={`audit-builder-question-refused-${question.key}`} /> : null}
    {problem !== undefined ? <PartMark testID={`audit-builder-question-problem-${question.key}`} message={problem} /> : null}
    </View>
  );
}
