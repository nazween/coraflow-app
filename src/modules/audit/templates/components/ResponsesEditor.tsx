/**
 * The responses of one question in the question sheet (task C-APP-AUD-04): what each type of the website has under it.
 *
 *  - Yes / No / N/A, Checkbox, Dropdown and Vacant Villa Inspection: a list of responses, each with a score and a flag, a Scoring
 *    switch and a default answer (template-builder.js lines 284-391).
 *  - Checkbox (Timed): a list of items (lines 392-407).
 *  - Slider: the smallest value, the largest value and the step (lines 408-415).
 *  - Number: a unit (lines 416-421).
 *
 * Every change goes straight into the template's state, so the draft on the phone always has it. Two things wait in the field instead:
 *  - a number that is not one yet (a blank score, "0." on the way to "0.5");
 *  - a response name that is another response's name. The keystroke is never refused: the field keeps what is typed and says the name is
 *    taken, and the state keeps the last name that was unique, because the scores, colours and flags are stored by name and must not be
 *    written over. When the field loses focus (or the sheet closes) it goes back to that last unique name.
 * What is typed belongs to the responses it was typed against: once the responses change in any other way (one is added or removed, a
 * ready-made set or another type is chosen, the scoring is switched), every field shows the state again.
 * A response cannot be reordered: a checkbox answer is stored as option indexes, and the website has no move either.
 */
import React, { useState } from 'react';
import { View } from 'react-native';

import { ChipGroup, Field, GlassButton, Icon, LinkButton, PressableScale, Section, Text, useTheme } from '@/ui';

import { RESPONSE_NAME_MESSAGE, RESPONSE_SAME_MESSAGE } from '../builder/payload';
import {
  addResponse,
  defaultAnswer,
  removeResponse,
  renameResponse,
  responseFlagged,
  responseScore,
  responseTexts,
  scoringOn,
  sectionAt,
  setDefaultAnswer,
  setResponseScore,
  setScoring,
  setSlider,
  setUnit,
  toggleResponseFlag,
} from '../builder/reducer';
import { typeDefOf, type BuilderQuestion, type BuilderState } from '../builder/types';
import { SwitchRow, type Change } from './BuilderParts';

export interface ResponsesEditorProps {
  state: BuilderState;
  sectionKey: string;
  question: BuilderQuestion;
  change: Change;
}

/** A number typed in a field: the number, or null while it is not one. */
function readNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** True when another response already has this name: the state is not renamed to it, because an answer is matched by the response's text. */
function nameTaken(names: readonly string[], index: number, text: string): boolean {
  const wanted = text.trim();
  return wanted !== '' && names.some((other, at) => at !== index && other.trim() === wanted);
}

/** The words under a response whose name is missing or is the name of another response. */
function nameProblem(question: BuilderQuestion, index: number): string | undefined {
  const names = responseTexts(question);
  const own = (names[index] ?? '').trim();
  if (own === '') return RESPONSE_NAME_MESSAGE;
  return names.some((other, at) => at !== index && other.trim() === own) ? RESPONSE_SAME_MESSAGE : undefined;
}

/** The responses a field's typed text was typed against: the question's type and every option it stores. */
function basisOf(question: BuilderQuestion | undefined): string {
  return JSON.stringify([question?.type ?? '', question?.options ?? null]);
}

/** What is typed in the fields and not in the state (yet), and the responses it was typed against. */
interface Typed {
  basis: string;
  values: Record<string, string>;
}

export function ResponsesEditor({ state, sectionKey, question, change }: ResponsesEditorProps) {
  const { color, space } = useTheme();
  const def = typeDefOf(question.type);
  const key = question.key;
  const basis = basisOf(question);
  const [typedState, setTypedState] = useState<Typed>({ basis, values: {} });
  // Text typed against other responses than these says nothing about these: the fields show the state.
  const typed = typedState.basis === basis ? typedState.values : {};

  /** Keeps (or, with null, drops) the typed text of one field. `nextBasis` is the responses once the change that goes with it is made. */
  const keepTyped = (field: string, text: string | null, nextBasis = basis) =>
    setTypedState((previous) => {
      const values = previous.basis === basis ? { ...previous.values } : {};
      if (text === null) delete values[field];
      else values[field] = text;
      return { basis: nextBasis, values };
    });

  /** Makes one change of the responses, and keeps (or drops) the typed text of the field it came from: the other fields keep theirs. */
  const commit = (update: (next: BuilderState) => BuilderState, field: string, text: string | null) => {
    keepTyped(field, text, basisOf(sectionAt(update(state), sectionKey)?.questions.find((entry) => entry.key === key)));
    change(update);
  };

  /** A name typed in the field of the response (or item) at `index`. */
  const rename = (names: readonly string[], index: number, text: string) => {
    const field = `name-${String(index)}`;
    if (nameTaken(names, index, text)) {
      // The field shows what was typed, with RESPONSE_SAME_MESSAGE under it; the state keeps the last unique name.
      keepTyped(field, text);
      return;
    }
    commit((next) => renameResponse(next, sectionKey, key, index, text), field, null);
  };

  /** The value and the words under the name field at `index`. */
  const nameField = (option: string, index: number) => {
    const waiting = typed[`name-${String(index)}`];
    return waiting === undefined ? { value: option, error: nameProblem(question, index) } : { value: waiting, error: RESPONSE_SAME_MESSAGE };
  };

  if (def.scored) {
    const scoring = scoringOn(question);
    const names = responseTexts(question);
    const chosen = defaultAnswer(question);
    const defaultIndex = chosen === null ? -1 : names.indexOf(chosen);
    return (
      <Section testID="audit-builder-q-responses" title="Responses" variant="small">
        <SwitchRow
          testID="audit-builder-q-scoring"
          label="Scoring"
          description="Each response has a score of its own."
          value={scoring}
          onChange={(on) => change((state2) => setScoring(state2, sectionKey, key, on))}
        />
        <View style={{ gap: space.sm }}>
          {names.map((option, index) => {
            const flagged = responseFlagged(question, option);
            const scoreKey = `score-${String(index)}`;
            const shown = nameField(option, index);
            return (
              <View key={index} testID={`audit-builder-q-response-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Field
                  testID={`audit-builder-q-response-name-${String(index)}`}
                  accessibilityLabel={`Response ${String(index + 1)}`}
                  value={shown.value}
                  onChange={(text) => rename(names, index, text)}
                  onBlur={() => keepTyped(`name-${String(index)}`, null)}
                  error={shown.error}
                  returnKeyType="done"
                  maxLength={200}
                  style={{ flex: 1 }}
                />
                <PressableScale
                  testID={`audit-builder-q-response-flag-${String(index)}`}
                  accessibilityRole="button"
                  accessibilityLabel={flagged ? `Flagged: ${option}` : `Not flagged: ${option}`}
                  accessibilityHint="A flagged response asks for a follow-up."
                  accessibilityState={{ selected: flagged }}
                  onPress={() => change((state2) => toggleResponseFlag(state2, sectionKey, key, option))}
                  style={{ width: space.hit, height: space.hit, borderRadius: space.hit / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: flagged ? color.coralTint : color.fill }}
                >
                  <Icon name="alert" size={18} color={flagged ? color.coralInk : color.muted} strokeWidth="strong" />
                </PressableScale>
                {scoring ? (
                  <Field
                    testID={`audit-builder-q-response-score-${String(index)}`}
                    accessibilityLabel={`Score of ${option}`}
                    value={typed[scoreKey] ?? String(responseScore(question, option))}
                    onChange={(text) => {
                      const parsed = readNumber(text);
                      if (parsed === null) keepTyped(scoreKey, text);
                      else commit((state2) => setResponseScore(state2, sectionKey, key, option, parsed), scoreKey, text);
                    }}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    maxLength={8}
                    style={{ width: 84 }}
                  />
                ) : null}
                {question.type !== 'yes_no_na' ? (
                  <GlassButton
                    testID={`audit-builder-q-response-remove-${String(index)}`}
                    icon="x"
                    accessibilityLabel={`Remove ${option.trim() === '' ? `response ${String(index + 1)}` : option}`}
                    onPress={() => change((state2) => removeResponse(state2, sectionKey, key, index))}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
        <LinkButton testID="audit-builder-q-add-response" label="Add response" icon="plus" onPress={() => change((state2) => addResponse(state2, sectionKey, key))} />
        <Section testID="audit-builder-q-default" title="Default answer" variant="small">
          <ChipGroup
            testID="audit-builder-q-default-answer"
            accessibilityLabel="Default answer"
            // By place, not by name: a blank name would be "None" and two equal names would be one chip.
            options={[{ value: '', label: 'None' }, ...names.map((option, index) => ({ value: String(index), label: option.trim() === '' ? `Response ${String(index + 1)}` : option }))]}
            value={defaultIndex < 0 ? '' : String(defaultIndex)}
            onChange={(value) => change((state2) => setDefaultAnswer(state2, sectionKey, key, value === '' ? null : (names[Number(value)] ?? null)))}
          />
        </Section>
      </Section>
    );
  }

  if (question.type === 'checkbox_timed') {
    const names = responseTexts(question);
    return (
      <Section testID="audit-builder-q-items" title="Items" variant="small">
        <Text role="caption" tone="muted">
          Each item records the time it is checked during the inspection.
        </Text>
        <View style={{ gap: space.sm }}>
          {names.map((option, index) => (
            <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Field
                testID={`audit-builder-q-item-name-${String(index)}`}
                accessibilityLabel={`Item ${String(index + 1)}`}
                value={nameField(option, index).value}
                onChange={(text) => rename(names, index, text)}
                onBlur={() => keepTyped(`name-${String(index)}`, null)}
                error={nameField(option, index).error}
                returnKeyType="done"
                maxLength={200}
                style={{ flex: 1 }}
              />
              <GlassButton
                testID={`audit-builder-q-item-remove-${String(index)}`}
                icon="x"
                accessibilityLabel={`Remove ${option.trim() === '' ? `item ${String(index + 1)}` : option}`}
                onPress={() => change((state2) => removeResponse(state2, sectionKey, key, index))}
              />
            </View>
          ))}
        </View>
        <LinkButton testID="audit-builder-q-add-item" label="Add item" icon="plus" onPress={() => change((state2) => addResponse(state2, sectionKey, key))} />
      </Section>
    );
  }

  if (question.type === 'slider') {
    const options = question.options ?? {};
    const fields = [
      { field: 'min', label: 'Minimum' },
      { field: 'max', label: 'Maximum' },
      { field: 'step', label: 'Step' },
    ] as const;
    return (
      <Section testID="audit-builder-q-slider" title="Slider" variant="small">
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {fields.map((entry) => (
            <Field
              key={entry.field}
              testID={`audit-builder-q-slider-${entry.field}`}
              label={entry.label}
              value={typed[entry.field] ?? String(options[entry.field] ?? 0)}
              onChange={(text) => {
                const parsed = readNumber(text);
                if (parsed === null) keepTyped(entry.field, text);
                else commit((state2) => setSlider(state2, sectionKey, key, entry.field, parsed), entry.field, text);
              }}
              keyboardType="decimal-pad"
              returnKeyType="done"
              maxLength={8}
              style={{ flex: 1 }}
            />
          ))}
        </View>
      </Section>
    );
  }

  if (question.type === 'number') {
    return (
      <Section testID="audit-builder-q-number" title="Number" variant="small">
        <Field
          testID="audit-builder-q-unit"
          label="Unit"
          value={typeof question.options?.unit === 'string' ? question.options.unit : ''}
          onChange={(unit) => change((state2) => setUnit(state2, sectionKey, key, unit))}
          placeholder="For example, °C"
          returnKeyType="done"
          maxLength={20}
        />
      </Section>
    );
  }

  return null;
}
