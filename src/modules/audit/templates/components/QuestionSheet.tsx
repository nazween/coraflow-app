/**
 * The question sheet of the template builder (task C-APP-AUD-04): one question, edited in a large sheet. It offers what the website's
 * expanded question row offers (public/audit/js/template-builder.js lines 248-425 and 738-859):
 *
 *  - the text of the question and its type, all 15 of the website, with the values each type starts with;
 *  - what the type has under it: responses with a score and a flag, a default answer, slider values or a unit (`./ResponsesEditor`);
 *  - the website's six ready-made sets of responses;
 *  - Required, and "Flag a No answer" (the website's `auto_fail`, shown there as Flagged responses);
 *  - the scoring weight, which the website keeps but never lets you change (it passes the stored value through);
 *  - the logic (`./LogicEditor`).
 *
 * Every change goes into the template's state at once, so nothing is lost when the sheet closes or the app is closed.
 */
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';

import { Button, ChipGroup, Field, Section, Sheet, TextArea, confirm, haptic, useTheme, type SheetProps } from '@/ui';

import { weightIsAllowed, WEIGHT_MESSAGE } from '../builder/payload';
import { applyPreset, presetOf, responseTexts, sectionAt, setQuestionType, updateQuestion, weightOf } from '../builder/reducer';
import { QUESTION_TYPE_DEFS, RESPONSE_PRESETS, sectionStandIn, type BuilderQuestion, type BuilderState, type QuestionType, type ResponsePreset } from '../builder/types';
import { SwitchRow, type Change } from './BuilderParts';
import { LogicEditor } from './LogicEditor';
import { ResponsesEditor } from './ResponsesEditor';

export const REPLACE_TITLE = 'Replace the responses?';
export const REPLACE_MESSAGE = 'The responses of this question, with their scores and flags, make way for the chosen set.';
export const WEIGHT_HINT = 'How many points the question is worth: 1 by default, 0 for a question that carries no points.';

export interface QuestionSheetProps {
  visible: boolean;
  onClose: () => void;
  opener?: SheetProps['opener'];
  state: BuilderState;
  /** The question being edited; null when the sheet is closed. */
  editing: { sectionKey: string; questionKey: string } | null;
  change: Change;
  /** While a save is being checked, the sheet takes no touch. */
  locked?: boolean;
}

export function QuestionSheet({ visible, onClose, opener, state, editing, change, locked = false }: QuestionSheetProps) {
  const section = editing === null ? null : sectionAt(state, editing.sectionKey);
  const question = editing === null ? undefined : section?.questions.find((entry) => entry.key === editing.questionKey);
  const open = visible && section !== null && question !== undefined;
  const position = section === null ? -1 : state.sections.indexOf(section);
  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title="Question"
      subtitle={section === null || position < 0 ? undefined : `In ${section.name.trim() === '' ? sectionStandIn(position) : section.name.trim()}`}
      opener={opener}
      detents={['large']}
    >
      {open && section !== null && question !== undefined ? (
        <View pointerEvents={locked ? 'none' : 'auto'}>
          <QuestionEditor key={`${section.key}:${question.key}`} state={state} sectionKey={section.key} question={question} change={change} onDone={onClose} />
        </View>
      ) : null}
    </Sheet>
  );
}

/** A weight as a field shows it: no trailing zeros, and 0 as "0" (a question that carries no points). */
export function weightToText(weight: number): string {
  return Number.isFinite(weight) && weight >= 0 ? String(weight) : '';
}

/** A weight typed in the field: the number, or null while the field is blank or holds no number (`Number('')` is 0, so blank is checked first). */
function readWeight(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

interface QuestionEditorProps {
  state: BuilderState;
  sectionKey: string;
  question: BuilderQuestion;
  change: Change;
  onDone: () => void;
}

function QuestionEditor({ state, sectionKey, question, change, onDone }: QuestionEditorProps) {
  const { space } = useTheme();
  // What is typed in the weight field until it is a weight the server takes; the state keeps the last one that was.
  const [weightText, setWeightText] = useState(weightToText(weightOf(state, sectionKey, question.key)));
  const weight = readWeight(weightText);
  const weightOk = weight !== null && weightIsAllowed(weight);
  const found = presetOf(question);

  const apply = useCallback(
    async (preset: ResponsePreset | undefined) => {
      if (preset === undefined) return;
      // Responses of the question's own make way: ask first. A new question, or one that already has this set, is changed at once.
      const own = responseTexts(question).length > 0 && found === null && question.options !== null;
      if (own) {
        const sure = await confirm({ title: REPLACE_TITLE, message: REPLACE_MESSAGE, confirmLabel: 'Replace', destructive: true });
        if (!sure) return;
        void haptic('warning');
      }
      change((next) => applyPreset(next, sectionKey, question.key, preset));
    },
    [change, sectionKey, question, found],
  );

  return (
    <View style={{ gap: space.md, paddingBottom: space.lg }}>
      <TextArea
        testID="audit-builder-q-text"
        label="Question"
        value={question.label}
        onChange={(label) => change((next) => updateQuestion(next, sectionKey, question.key, { label }))}
        placeholder="Type the question"
        maxLength={2000}
      />

      <Section testID="audit-builder-q-type-section" title="Type of response" variant="small">
        <ChipGroup
          testID="audit-builder-q-type"
          accessibilityLabel="Type of response"
          options={QUESTION_TYPE_DEFS.map((def) => ({ value: def.type, label: def.label, icon: def.icon }))}
          value={question.type}
          onChange={(type) => change((next) => setQuestionType(next, sectionKey, question.key, type as QuestionType))}
        />
      </Section>

      <ResponsesEditor state={state} sectionKey={sectionKey} question={question} change={change} />

      <Section testID="audit-builder-q-presets-section" title="Ready-made responses" variant="small">
        <ChipGroup
          testID="audit-builder-q-presets"
          accessibilityLabel="Ready-made responses"
          options={RESPONSE_PRESETS.map((preset, index) => ({ value: String(index), label: preset.label }))}
          value={found === null ? '' : String(RESPONSE_PRESETS.indexOf(found))}
          onChange={(value) => void apply(RESPONSE_PRESETS[Number(value)])}
        />
      </Section>

      <Section testID="audit-builder-q-rules-section" title="Answering" variant="small">
        <SwitchRow
          testID="audit-builder-q-required"
          label="Required"
          description="The inspection cannot be completed until this is answered."
          value={question.required}
          onChange={(required) => change((next) => updateQuestion(next, sectionKey, question.key, { required }))}
        />
        <SwitchRow
          testID="audit-builder-q-autofail"
          label="Flag a No answer"
          description="A No is flagged for a follow-up."
          value={question.auto_fail}
          onChange={(auto_fail) => change((next) => updateQuestion(next, sectionKey, question.key, { auto_fail }))}
        />
        <Field
          testID="audit-builder-q-weight"
          label="Scoring weight"
          hint={WEIGHT_HINT}
          reserveHint
          value={weightText}
          onChange={(text) => {
            setWeightText(text);
            const parsed = readWeight(text);
            // A weight the field cannot take stays in the field, with the message under it. The state keeps the last weight the server can store.
            if (parsed !== null && weightIsAllowed(parsed)) change((next) => updateQuestion(next, sectionKey, question.key, { scoring_weight: parsed }));
          }}
          keyboardType="decimal-pad"
          returnKeyType="done"
          maxLength={8}
          error={weightOk ? undefined : WEIGHT_MESSAGE}
        />
      </Section>

      <LogicEditor state={state} sectionKey={sectionKey} question={question} change={change} />

      <Button testID="audit-builder-q-done" label="Done" variant="secondary" block onPress={onDone} />
    </View>
  );
}
