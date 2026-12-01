/**
 * The logic of one question in the question sheet (task C-APP-AUD-04): "Show this question only when" other answers match.
 *
 * The website's shape (template-builder.js lines 949-1041): a switch, ALL or ANY, and a list of rules. A rule names another question of
 * the template by the id the server gave it, compares its answer (is, is not, is answered, is unanswered) with a value, and the
 * question is shown only when the rules match. A question that is not saved yet has no id, so it cannot be named: the sheet says so.
 */
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Card, ChipGroup, Field, LinkButton, Row, SearchField, Section, Segmented, Text, useTheme } from '@/ui';

import { addLogicRule, operatorLabel, removeLogicRule, setLogicCondition, setLogicEnabled, triggerOf, triggers, updateLogicRule } from '../builder/reducer';
import { LOGIC_CONDITIONS, LOGIC_OPERATORS, UNTITLED_QUESTION, type BuilderQuestion, type BuilderState, type LogicCondition, type LogicOperator, type LogicRule } from '../builder/types';
import { SwitchRow, type Change } from './BuilderParts';

export interface LogicEditorProps {
  state: BuilderState;
  sectionKey: string;
  question: BuilderQuestion;
  change: Change;
}

const NO_RULES = 'The question is always shown.';
const NO_TRIGGERS = 'A rule can only name a question that is already saved. Save the template, then come back to add a rule.';

function sectionNameOf(state: BuilderState, questionKey: string): string {
  for (const section of state.sections) {
    if (section.questions.some((question) => question.key === questionKey)) return section.name.trim() === '' ? '' : section.name.trim();
  }
  return '';
}

export function LogicEditor({ state, sectionKey, question, change }: LogicEditorProps) {
  const { space } = useTheme();
  const [picking, setPicking] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  // The website's own test (`logic_json && logic_json.enabled`): a stored logic that was switched off reads as off.
  const logic = question.logic?.enabled === true ? question.logic : null;
  const candidates = useMemo(() => triggers(state, sectionKey, question.key), [state, sectionKey, question.key]);

  return (
    <Section testID="audit-builder-q-logic" title="Show this question only when" variant="small">
      <SwitchRow
        testID="audit-builder-q-logic-switch"
        label="A rule matches"
        description="Without a rule the question is always shown."
        value={logic !== null}
        onChange={(on) => {
          setPicking(null);
          change((next) => setLogicEnabled(next, sectionKey, question.key, on));
        }}
      />
      {logic === null ? null : (
        <View style={{ gap: space.md }}>
          {logic.rules.length > 0 ? (
            <Segmented
              testID="audit-builder-q-logic-condition"
              accessibilityLabel="Rules"
              options={LOGIC_CONDITIONS}
              value={logic.condition}
              onChange={(value) => change((next) => setLogicCondition(next, sectionKey, question.key, value as LogicCondition))}
            />
          ) : null}
          {logic.rules.map((rule, index) => (
            <RuleCard
              key={index}
              state={state}
              rule={rule}
              candidates={candidates}
              picking={picking === index}
              search={search}
              onSearch={setSearch}
              onPick={() => {
                setSearch('');
                setPicking(picking === index ? null : index);
              }}
              onChoose={(triggerKey) => {
                const trigger = candidates.find((entry) => entry.key === triggerKey);
                if (trigger === undefined) return;
                change((next) => updateLogicRule(next, sectionKey, question.key, index, { question_id: trigger.id }));
                setPicking(null);
              }}
              onOperator={(operator) => change((next) => updateLogicRule(next, sectionKey, question.key, index, { operator }))}
              onValue={(value) => change((next) => updateLogicRule(next, sectionKey, question.key, index, { value }))}
              onRemove={() => {
                setPicking(null);
                change((next) => removeLogicRule(next, sectionKey, question.key, index));
              }}
            />
          ))}
          {logic.rules.length === 0 ? <Text role="caption" tone="muted">{NO_RULES}</Text> : null}
          {candidates.length === 0 ? <Text role="caption" tone="muted">{NO_TRIGGERS}</Text> : <LinkButton testID="audit-builder-q-add-rule" label="Add rule" icon="plus" onPress={() => change((next) => addLogicRule(next, sectionKey, question.key))} />}
        </View>
      )}
    </Section>
  );
}

interface RuleCardProps {
  state: BuilderState;
  rule: LogicRule;
  /** The saved questions of the template, other than the one being edited, that take an answer. */
  candidates: readonly BuilderQuestion[];
  picking: boolean;
  search: string;
  onSearch: (text: string) => void;
  onPick: () => void;
  onChoose: (questionKey: string) => void;
  onOperator: (operator: LogicOperator) => void;
  onValue: (value: string) => void;
  onRemove: () => void;
}

/** One rule: the question it compares, how, with what, and the way to remove it. */
function RuleCard({ state, rule, candidates, picking, search, onSearch, onPick, onChoose, onOperator, onValue, onRemove }: RuleCardProps) {
  const { space } = useTheme();
  const trigger = triggerOf(state, rule);
  const title = trigger === null ? (rule.question_id === null ? 'Choose a question' : 'A question that is no longer in the template') : trigger.label.trim() === '' ? UNTITLED_QUESTION : trigger.label.trim();
  const compares = rule.operator === 'equals' || rule.operator === 'not_equals';
  const matched = candidates.filter((entry) => (entry.label === '' ? UNTITLED_QUESTION : entry.label).toLowerCase().includes(search.trim().toLowerCase()));
  const shown = matched.slice(0, 40);

  return (
    <Card padded testID="audit-builder-q-rule" style={{ gap: space.md }}>
      <Row
        testID="audit-builder-q-rule-question"
        title={title}
        subtitle={trigger === null ? "Chooses the question whose answer is compared" : sectionNameOf(state, trigger.key)}
        onPress={onPick}
        accessibilityHint="Chooses the question whose answer is compared"
      />
      {picking ? (
        <View style={{ gap: space.sm }}>
          <SearchField testID="audit-builder-q-rule-search" value={search} onChange={onSearch} placeholder="Search questions" onCancel={() => onSearch('')} />
          <Card>
            {shown.map((entry) => (
              <Row key={entry.key} testID={`audit-builder-q-rule-choice-${entry.id}`} title={entry.label.trim() === '' ? UNTITLED_QUESTION : entry.label.trim()} subtitle={sectionNameOf(state, entry.key)} onPress={() => onChoose(entry.key)} />
            ))}
          </Card>
          {matched.length > shown.length ? (
            <Text role="caption" tone="muted" testID="audit-builder-q-rule-more">
              {`Showing ${String(shown.length)} of ${String(matched.length)}. Search to find the rest.`}
            </Text>
          ) : null}
        </View>
      ) : null}
      <ChipGroup
        testID="audit-builder-q-rule-operator"
        accessibilityLabel="Comparison"
        options={LOGIC_OPERATORS.map((entry) => ({ value: entry.operator, label: operatorLabel(entry.operator) }))}
        value={rule.operator}
        onChange={(value) => onOperator(value as LogicOperator)}
      />
      {compares ? <Field testID="audit-builder-q-rule-value" label="Value" value={rule.value} onChange={onValue} placeholder="The answer it is compared with" returnKeyType="done" maxLength={200} /> : null}
      <LinkButton testID="audit-builder-q-rule-remove" label="Remove rule" icon="x" onPress={onRemove} />
    </Card>
  );
}
