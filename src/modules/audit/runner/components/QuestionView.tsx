/**
 * One step of the inspection (task C-APP-AUD-02; mockup phone 7): the section, the question, the answer control of its type,
 * the line that says whether the answer is saved, the readable error when Next stopped here, and the photo and note area.
 *
 * Every question type the website's runner renders has its control (README.md lists them). The website's own formats are kept
 * (`questions.ts`): a checkbox answer is the indexes of the ticked options joined by "||", the list types are JSON text.
 *
 * When Next stops at a required question its answer control shakes; when it stops at an answer that needs evidence, the
 * photo and note area shakes and its Add tile gets a danger outline. Under Reduce Motion both flash instead (REVIEW.md C3).
 * The sentence is always there, next to the control it is about, and the question is scrolled back to its top so it is seen.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { DateField, TimeField } from '@/features/opskit';
import { PortalImage } from '@/lib/api';
import { requireOnline } from '@/lib/net';
import { Button, CheckRow, Chip, Field, Icon, LinkButton, Pill, ProgressBar, Spinner, Stepper, Text, TextArea, haptic, toast, useTheme, type SheetProps } from '@/ui';

import { auditTime, toAuditDateTime } from '../../dates';
import { AnswerTiles } from './AnswerTiles';
import { Attention } from './Attention';
import { ADD_PHOTO_LABEL, EvidenceArea } from './EvidenceArea';
import { ANNOTATE_OFFLINE_MESSAGE, PhotoAnnotator } from './PhotoAnnotator';
import { SIGNATURE_OFFLINE_MESSAGE, SignatureSheet } from './SignatureSheet';
import {
  blankItem,
  checkedIndexes,
  isAnswered,
  needsEvidence,
  optionFlagged,
  optionsOf,
  timedStamp,
  type Block,
  type QuestionRow as InspectionQuestion,
  type SnagItem,
  type Step,
} from '../questions';
import type { EffectiveAnswer, Runner, RunnerPhoto, SaveState } from '../useRunner';

export const REQUIRED_MESSAGE = 'This question is required. Answer it to move on.';
export const EVIDENCE_MESSAGE = 'Add a photo or a note so the team can see what needs fixing.';
export const NOT_ANSWERED_WORD = 'Not answered yet';
export const SAVING_WORD = 'Saving...';
export const SAVED_OFFLINE_WORD = 'Kept on this phone. It is sent when you are back online.';
export const SAVED_WORD = 'Answer saved';
export const NOT_SAVED_WORD = 'Not saved';
export const RETRY_WORD = 'Try again';
export const FLAG_LABEL = 'Flag';
/** The words of the Flag control once the question (the item) is flagged. */
export const UNFLAG_LABEL = 'Remove flag';
export const FLAGGED_LABEL = 'Flagged. Tap to take the flag off';
/** The visible state of a flagged question or item: an icon and this word on a danger pill (never colour alone). */
export const FLAGGED_WORD = 'Flagged';
/** Said when a photo, a deleted photo, a retry or "Try again" could not be handed to the phone's queue. */
export const QUEUE_FAILED_MESSAGE = "We couldn't save that on this phone. Try again.";
export const ADD_NOTE_LABEL = 'Add note';
export const SIGN_LABEL = 'Sign';
export const ADD_ITEM_LABEL = 'Add new item';
export const REMOVE_ITEM_LABEL = 'Remove';
export const REQUIRED_WORD = 'Required';
export const CHECK_ALL_WORD = 'Check all';
export const UNCHECK_ALL_WORD = 'Uncheck all';
export const SECTION_WORD = 'Section';
export const INSTRUCTION_WORD = 'Instruction';

/** The types whose answer is not a value: no flag, note and photo of the question, and no "saved" line of their own. */
const NO_VALUE: readonly string[] = ['snagging', 'snagging_choice', 'checkbox_timed'];

/**
 * The types with no "Answer saved" line: the list types, and the photo and signature questions, whose files carry their own
 * state on screen (a photo is "Uploading" or "Upload failed"; a signature is there once it is saved).
 */
const NO_SAVED_LINE: readonly string[] = [...NO_VALUE, 'photo', 'signature'];

/** A step the view shows: a question, a section header or an instruction (never the finish step). */
export type ViewStep = Exclude<Step, { kind: 'finish' }>;

/** Runs a write of the phone's queue; a storage or outbox error is said, never left as an unhandled rejection. */
function settle(job: Promise<unknown>): void {
  job.catch(() => toast({ message: QUEUE_FAILED_MESSAGE, tone: 'danger' }));
}

function placeholderOf(question: InspectionQuestion): string {
  const value = question.options_json?.placeholder;
  return typeof value === 'string' && value !== '' ? value : 'Enter your answer...';
}

/** The numbers of a slider question, with the website's defaults. */
function sliderOf(question: InspectionQuestion): { min: number; max: number; step: number } {
  const read = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
  return { min: read(question.options_json?.min, 0), max: read(question.options_json?.max, 10), step: read(question.options_json?.step, 1) };
}

/** Whether the question is answered, counting the files of a photo and a signature question. */
function isQuestionAnswered(question: InspectionQuestion, answer: EffectiveAnswer, photos: number, signatures: number): boolean {
  if (question.type === 'photo') return photos > 0;
  if (question.type === 'signature') return signatures > 0;
  return isAnswered(question, answer.value);
}

export interface QuestionViewProps {
  runner: Runner;
  step: ViewStep;
  /** Why Next stopped here, or null. */
  error: Block | null;
  /** The shakes (the flashes under Reduce Motion): one count for the answer control, one for the photo and note area. */
  pulse: { choices: number; evidence: number };
  /** When the server's copy was last read: the time the "saved" line names. */
  savedAt: number;
  /** The answer was changed: the error goes. */
  onAnswered: () => void;
  /** The camera came back with a picture. */
  onFlash: () => void;
  /** What stands above the question and scrolls with it (the banners of the runner). */
  header?: React.ReactNode;
  testID?: string;
}

/** What is being marked up, and the tile that opened it (focus goes back there). */
interface Annotating {
  photo: RunnerPhoto;
  opener: SheetProps['opener'];
}

export function QuestionView({ runner, step, error, pulse, savedAt, onAnswered, onFlash, header, testID = 'audit-question' }: QuestionViewProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const [signing, setSigning] = useState(false);
  const [annotating, setAnnotating] = useState<Annotating | null>(null);
  const signRef = useRef<View>(null);
  const scroll = useRef<ScrollView>(null);

  const { question, section } = step.question;
  const answer = runner.answerOf(question);
  const readOnly = runner.readOnly !== null;
  const signatures = runner.inspection?.signatures ?? [];

  // The photo and note area opens by itself for an answer that needs evidence, or when the question has a note or a photo
  // (one whose upload failed too: it stays on screen with Retry).
  const [opened, setOpened] = useState(false);
  const evidence = runner.evidenceOf(question);
  const shownPhotos = runner.photosOf(question, null);
  const needsNow = answer.value !== null && needsEvidence(question, answer.value);
  const evidenceOpen = question.type === 'photo' || needsNow || opened || evidence.notes !== '' || shownPhotos.length > 0;

  // Next stopped here: the question goes back to its top, so the sentence and the shake (or the flash) are fully visible
  // (REVIEW.md C3). Still, not animated, under Reduce Motion.
  useEffect(() => {
    if (error !== null) scroll.current?.scrollTo({ y: 0, animated: !theme.reduceMotion });
  }, [error, theme.reduceMotion]);

  const answered = isQuestionAnswered(question, answer, evidence.photos, signatures.length);
  const saveState: SaveState = step.kind === 'question' && answered ? runner.saveStateOf(question) : 'none';

  const eyebrow = (
    <Text role="caption" tone="muted" style={styles.eyebrow} testID={`${testID}-section`}>
      {section.name.toUpperCase()}
    </Text>
  );

  const openMarker = (photo: RunnerPhoto, opener: SheetProps['opener']): void => {
    void haptic('selection');
    requireOnline(() => setAnnotating({ photo, opener }), { toast, message: ANNOTATE_OFFLINE_MESSAGE });
  };

  return (
    <ScrollView
      ref={scroll}
      // With a note or a text answer focused, a tap on a tile, a check row or Flag acts at once: it does not only put the
      // keyboard away, as in every ScrollView of the app that holds controls.
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: space.sm, paddingBottom: 150, paddingHorizontal: 20 }}
      showsVerticalScrollIndicator={false}
      testID={`${testID}-scroll`}
    >
      {header}
      {step.kind === 'label' ? (
        <View style={{ gap: space.xs }} testID={`${testID}-label`}>
          {eyebrow}
          <Text role="title" tone="lagoon" accessibilityRole="header" testID={`${testID}-title`}>
            {question.label}
          </Text>
          <Text role="caption" tone="muted">
            {SECTION_WORD}
          </Text>
        </View>
      ) : null}

      {step.kind === 'note' ? (
        <View style={{ gap: space.xs }} testID={`${testID}-note`}>
          {eyebrow}
          <View style={[styles.noteCard, { backgroundColor: color.sand, borderRadius: theme.radius.card }]} testID={`${testID}-title`}>
            <Text role="body" light>
              {question.label}
            </Text>
          </View>
          <Text role="caption" tone="muted">
            {INSTRUCTION_WORD}
          </Text>
        </View>
      ) : null}

      {step.kind === 'question' ? (
        <>
          <Attention pulse={error === 'required' ? pulse.choices : 0} testID={`${testID}-control`}>
            <View style={{ gap: space.xs }}>
              {eyebrow}
              <Text role="title" tone="lagoon" accessibilityRole="header" testID={`${testID}-title`}>
                {question.label}
              </Text>
              {question.required ? (
                <View style={styles.required}>
                  <Icon name="asterisk" size={13} color={color.coralInk} strokeWidth="strong" />
                  <Text role="caption" tone="coralInk">
                    {REQUIRED_WORD}
                  </Text>
                </View>
              ) : null}
              {answer.flagged && !NO_VALUE.includes(question.type) && question.type !== 'signature' ? (
                <Pill label={FLAGGED_WORD} icon="alert" tone="danger" style={styles.flagged} testID={`${testID}-flagged`} />
              ) : null}

              <AnswerControl runner={runner} question={question} answer={answer} disabled={readOnly} onAnswered={onAnswered} onFlash={onFlash} onAnnotate={openMarker} testID={testID} />

              {question.type === 'signature' ? (
                <View style={{ gap: space.sm }} testID={`${testID}-signatures`}>
                  {signatures.map((signature) => (
                    <View key={signature.id} style={styles.signatureRow}>
                      <PortalImage
                        uri={signature.file_path}
                        contentFit="contain"
                        style={styles.signature}
                        accessibilityLabel={`Signature of ${signature.signer_name ?? 'the signer'}`}
                        testID={`${testID}-signature-image`}
                      />
                      <Text role="caption" tone="muted">
                        {signature.signer_name ?? ''}
                      </Text>
                    </View>
                  ))}
                  <Button
                    ref={signRef}
                    label={SIGN_LABEL}
                    icon="pencil"
                    variant="secondary"
                    disabled={readOnly}
                    onPress={() => {
                      void haptic('selection');
                      requireOnline(() => setSigning(true), { toast, message: SIGNATURE_OFFLINE_MESSAGE });
                    }}
                    testID={`${testID}-sign`}
                  />
                </View>
              ) : null}
            </View>
          </Attention>

          {!NO_VALUE.includes(question.type) && question.type !== 'signature' ? (
            <View style={styles.tools} testID={`${testID}-tools`}>
              <LinkButton
                label={answer.flagged ? UNFLAG_LABEL : FLAG_LABEL}
                icon={answer.flagged ? 'x' : 'alert'}
                size="sm"
                accessibilityLabel={answer.flagged ? FLAGGED_LABEL : FLAG_LABEL}
                accessibilityState={{ selected: answer.flagged }}
                disabled={readOnly}
                onPress={() => {
                  void haptic('selection');
                  runner.setFlag(question, !answer.flagged);
                  onAnswered();
                }}
                testID={`${testID}-flag`}
              />
              {question.type !== 'photo' ? (
                <>
                  <LinkButton label={ADD_NOTE_LABEL} icon="pencil" size="sm" disabled={readOnly} onPress={() => setOpened(true)} testID={`${testID}-add-note`} />
                  <LinkButton label={ADD_PHOTO_LABEL} icon="camera" size="sm" disabled={readOnly} onPress={() => setOpened(true)} testID={`${testID}-add-photo`} />
                </>
              ) : null}
            </View>
          ) : null}

          {!NO_SAVED_LINE.includes(question.type) ? (
            <SavedLine state={saveState} online={runner.online} savedAt={savedAt} onRetry={() => settle(runner.queue.retryAnswers())} testID={`${testID}-saved`} />
          ) : null}

          {error ? (
            <View
              accessible
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={[styles.error, { backgroundColor: color.card, borderColor: color.danger }]}
              testID={`${testID}-error`}
            >
              <Icon name="alert" size={18} color={color.danger} strokeWidth="strong" />
              <Text role="callout" tone="danger" style={styles.errorText}>
                {error === 'required' ? REQUIRED_MESSAGE : EVIDENCE_MESSAGE}
              </Text>
            </View>
          ) : null}

          {question.type !== 'signature' && (evidenceOpen || error === 'evidence') ? (
            <Attention pulse={error === 'evidence' ? pulse.evidence : 0} testID={`${testID}-evidence`}>
              <EvidenceArea
                photos={runner.photosOf(question, null)}
                notes={answer.notes}
                onNote={(notes) => {
                  // The area stays open while the person types, also when they clear the note.
                  setOpened(true);
                  runner.setNote(question, notes);
                  onAnswered();
                }}
                onAdd={(image) => settle(runner.queue.addPhoto(image, question.id ?? 0, null))}
                onDelete={(photo) => settle(runner.deletePhoto(photo))}
                onRemove={(photo) => settle(runner.deletePhoto(photo))}
                onRetry={(photo) => settle(runner.retryPhoto(photo))}
                onAnnotate={openMarker}
                readOnly={readOnly}
                need={error === 'evidence'}
                onCaptured={onFlash}
                testID={`${testID}-evidence-area`}
              />
            </Attention>
          ) : null}
        </>
      ) : null}

      <SignatureSheet
        visible={signing}
        onClose={() => setSigning(false)}
        inspectionId={runner.inspection?.id ?? 0}
        signerName={runner.signerName}
        onSaved={() => runner.refresh()}
        onRefused={() => runner.refresh()}
        opener={signRef}
      />
      <PhotoAnnotator
        visible={annotating !== null}
        photo={annotating?.photo ?? null}
        opener={annotating?.opener}
        onClose={() => setAnnotating(null)}
        onSaved={runner.markAnnotated}
        onRefused={() => runner.refresh()}
        inspectionId={runner.inspection?.id ?? 0}
      />
    </ScrollView>
  );
}

/** The line under the answer: not answered, on its way, saved (with the time), or refused with a way to try again. */
export function SavedLine({
  state,
  online,
  savedAt,
  onRetry,
  testID = 'audit-saved',
}: {
  state: SaveState;
  online: boolean;
  savedAt: number;
  onRetry: () => void;
  testID?: string;
}) {
  const theme = useTheme();
  const { color } = theme;
  const tone = state === 'saved' ? 'tealInk' : state === 'failed' ? 'danger' : 'muted';
  const time = savedAt > 0 ? auditTime(toAuditDateTime(savedAt)) : '';
  const words =
    state === 'none'
      ? NOT_ANSWERED_WORD
      : state === 'saving'
        ? online
          ? SAVING_WORD
          : SAVED_OFFLINE_WORD
        : state === 'failed'
          ? NOT_SAVED_WORD
          : time !== ''
            ? `${SAVED_WORD} · ${time}`
            : SAVED_WORD;
  // The state is one stop of a screen reader and "Try again" another: inside one accessible view iOS merges them, and the
  // button could not be reached.
  return (
    <View style={styles.saved} testID={testID}>
      <View accessible accessibilityLabel={words} accessibilityLiveRegion="polite" style={styles.savedState}>
        {state === 'saving' ? <Spinner size={16} thickness={2} /> : null}
        {state === 'saved' ? <Icon name="check-circle" size={20} color={color.tealInk} strokeWidth="strong" /> : null}
        {state === 'failed' ? <Icon name="alert" size={20} color={color.danger} strokeWidth="strong" /> : null}
        <Text role="subhead" tone={tone} style={styles.savedText} testID={`${testID}-text`}>
          {words}
        </Text>
      </View>
      {state === 'failed' ? <LinkButton label={RETRY_WORD} icon="refresh" size="sm" onPress={onRetry} testID={`${testID}-retry`} /> : null}
    </View>
  );
}

interface ControlProps {
  runner: Runner;
  question: InspectionQuestion;
  answer: EffectiveAnswer;
  disabled: boolean;
  onAnswered: () => void;
  onFlash: () => void;
  onAnnotate: (photo: RunnerPhoto, opener: SheetProps['opener']) => void;
  testID: string;
}

/** The answer control of the question's type. A photo question is answered in the photo area; a signature on the pad. */
function AnswerControl({ runner, question, answer, disabled, onAnswered, onFlash, onAnnotate, testID }: ControlProps) {
  const { space } = useTheme();
  const set = (value: string): void => {
    runner.setValue(question, value);
    onAnswered();
  };

  switch (question.type) {
    case 'yes_no_na':
    case 'dropdown':
      return (
        <AnswerTiles
          options={optionsOf(question)}
          selected={answer.value}
          onChoose={(option) => {
            runner.setChoice(question, option);
            onAnswered();
          }}
          disabled={disabled}
          accessibilityLabel="Answer"
          testID={`${testID}-tiles`}
        />
      );
    case 'text':
      return <TextArea value={answer.value ?? ''} onChange={set} placeholder={placeholderOf(question)} accessibilityLabel="Your answer" disabled={disabled} testID={`${testID}-text`} />;
    case 'number':
      return <NumberControl value={answer.value ?? ''} onChange={set} unit={numberUnit(question)} disabled={disabled} testID={`${testID}-number`} />;
    case 'date':
      return <DateField label="Date" value={answer.value} onChange={set} disabled={disabled} testID={`${testID}-date`} />;
    case 'datetime':
      // The website's `datetime-local` value: "Y-m-dTHH:mm", written only once both the date and the time are chosen.
      return <DateTimeControl value={answer.value ?? ''} onChange={set} disabled={disabled} testID={testID} />;
    case 'slider': {
      const { min, max, step } = sliderOf(question);
      const parsed = answer.value !== null && answer.value !== '' ? Number(answer.value) : NaN;
      const current = Number.isFinite(parsed) ? parsed : min;
      return (
        <View style={{ gap: space.sm }}>
          <Stepper value={current} min={min} max={max} step={step} label="Value" disabled={disabled} onChange={(value) => set(String(value))} testID={`${testID}-slider`} />
          <ProgressBar value={max > min ? (current - min) / (max - min) : 0} accessibilityLabel="Value on the scale" valueText={`${String(current)} of ${String(max)}`} />
          <View style={styles.scale}>
            <Text role="caption" tone="muted">
              {String(min)}
            </Text>
            <Text role="caption" tone="muted">
              {String(max)}
            </Text>
          </View>
        </View>
      );
    }
    case 'checkbox': {
      const options = optionsOf(question);
      const checked = checkedIndexes(answer.value, options);
      return (
        <View>
          {options.map((option, index) => (
            <CheckRow
              key={`${String(index)}-${option}`}
              label={option}
              value={checked.includes(index)}
              disabled={disabled}
              onChange={(on) => {
                runner.setChecks(question, on ? [...checked, index] : checked.filter((at) => at !== index));
                onAnswered();
              }}
              testID={`${testID}-check-${String(index)}`}
            />
          ))}
        </View>
      );
    }
    case 'snagging':
    case 'snagging_choice':
    case 'checkbox_timed':
      return <ListEditor runner={runner} question={question} disabled={disabled} onAnswered={onAnswered} onFlash={onFlash} onAnnotate={onAnnotate} testID={`${testID}-list`} />;
    case 'photo':
    case 'signature':
      return null;
    default:
      // A type this app does not know yet is answered with text, as the website's runner does.
      return <TextArea value={answer.value ?? ''} onChange={set} placeholder={placeholderOf(question)} accessibilityLabel="Your answer" disabled={disabled} testID={`${testID}-text`} />;
  }
}

/** The unit of a number question (`options_json.unit`), or null. */
function numberUnit(question: InspectionQuestion): string | null {
  const unit = question.options_json?.unit;
  return typeof unit === 'string' && unit !== '' ? unit : null;
}

export const NEGATIVE_LABEL = 'Negative number';

interface ValueControlProps {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  testID: string;
}

/**
 * A number question. The website's `<input type="number">` takes a decimal and a negative value (a fridge temperature), so
 * the pad has a decimal point, and a chip puts the minus sign on: before the number is typed, or after.
 */
function NumberControl({ value, onChange, unit, disabled, testID }: ValueControlProps & { unit: string | null }) {
  const { space } = useTheme();
  // The minus sign was asked for before anything was typed: it goes on the number that comes.
  const [minus, setMinus] = useState(false);
  const negative = value.startsWith('-') || minus;
  const flip = (): void => {
    if (value === '' || value === '-') setMinus((previous) => !previous);
    else onChange(value.startsWith('-') ? value.slice(1) : `-${value}`);
  };
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Field
          value={value}
          // The minus sign comes from the chip, so the value is never made negative twice.
          onChange={(next) => onChange(minus && next !== '' && !next.startsWith('-') ? `-${next}` : next)}
          keyboardType="decimal-pad"
          placeholder="Enter number..."
          accessibilityLabel="Number"
          disabled={disabled}
          style={styles.grow}
          testID={testID}
        />
        {unit !== null ? (
          <Text role="body" tone="muted">
            {unit}
          </Text>
        ) : null}
      </View>
      <Chip label={NEGATIVE_LABEL} icon="minus" selected={negative} disabled={disabled} onPress={flip} testID={`${testID}-negative`} />
    </View>
  );
}

/**
 * A date and a time. The answer is the website's `datetime-local` value, "Y-m-dTHH:mm", which that input writes only once
 * both are chosen: the answer stays empty until then, and the half chosen already is kept here.
 */
function DateTimeControl({ value, onChange, disabled, testID }: ValueControlProps) {
  const { space } = useTheme();
  const [date = '', time = ''] = value.split('T');
  const [half, setHalf] = useState<{ date: string; time: string } | null>(null);
  const shownDate = date !== '' ? date : (half?.date ?? '');
  const shownTime = time !== '' ? time : (half?.time ?? '');
  const set = (nextDate: string, nextTime: string): void => {
    const whole = nextDate !== '' && nextTime !== '';
    setHalf(whole ? null : { date: nextDate, time: nextTime });
    onChange(whole ? `${nextDate}T${nextTime}` : '');
  };
  return (
    <View style={{ gap: space.sm }}>
      <DateField label="Date" value={shownDate} onChange={(nextDate) => set(nextDate, shownTime)} disabled={disabled} testID={`${testID}-date`} />
      <TimeField label="Time" value={shownTime} onChange={(nextTime) => set(shownDate, nextTime)} disabled={disabled} testID={`${testID}-time`} />
    </View>
  );
}

interface ListProps {
  runner: Runner;
  question: InspectionQuestion;
  disabled: boolean;
  onAnswered: () => void;
  onFlash: () => void;
  onAnnotate: (photo: RunnerPhoto, opener: SheetProps['opener']) => void;
  testID: string;
}

/** The items of a snagging question, of one with a choice per item, or of one with timed ticks per item. */
function ListEditor({ runner, question, disabled, onAnswered, onFlash, onAnnotate, testID }: ListProps) {
  const theme = useTheme();
  const { color, radius, space } = theme;
  const stored = runner.itemsOf(question);
  const items = stored.length > 0 ? stored : [blankItem(question.type)];
  const options = optionsOf(question);
  const timed = question.type === 'checkbox_timed';
  const withChoice = question.type === 'snagging_choice';
  const placeholder = timed ? 'Enter item name...' : 'Describe the issue...';

  const set = (next: SnagItem[], removed?: number): void => {
    runner.setItems(question, next, removed);
    onAnswered();
  };
  const patch = (index: number, changes: Partial<SnagItem>): void => set(items.map((item, at) => (at === index ? { ...item, ...changes } : item)));

  return (
    <View style={{ gap: space.sm }}>
      {items.map((item, index) => {
        const checks = item.checks ?? {};
        const allChecked = options.length > 0 && options.every((option) => checks[option]?.checked === true);
        const name = String(index + 1);
        return (
          <View
            key={index}
            style={[styles.item, { borderColor: item.flagged ? color.danger : color.sep, borderRadius: radius.field, padding: space.md, gap: space.sm }]}
            testID={`${testID}-item-${name}`}
          >
            <View style={styles.itemHead}>
              <Text role="callout" tone="lagoon" tabular>
                {name}
              </Text>
              <Field
                value={item.text}
                onChange={(text) => patch(index, { text })}
                placeholder={placeholder}
                accessibilityLabel={`Item ${name}`}
                disabled={disabled}
                style={styles.grow}
                testID={`${testID}-item-${name}-text`}
              />
              <LinkButton
                label={item.flagged ? UNFLAG_LABEL : FLAG_LABEL}
                icon={item.flagged ? 'x' : 'alert'}
                size="sm"
                accessibilityLabel={item.flagged ? `Item ${name} flagged. Tap to take the flag off` : `Flag item ${name}`}
                accessibilityState={{ selected: item.flagged }}
                disabled={disabled}
                onPress={() => {
                  void haptic('selection');
                  patch(index, { flagged: !item.flagged });
                }}
                testID={`${testID}-item-${name}-flag`}
              />
            </View>
            {item.flagged ? <Pill label={FLAGGED_WORD} icon="alert" tone="danger" style={styles.flagged} testID={`${testID}-item-${name}-flagged`} /> : null}

            {withChoice ? (
              <AnswerTiles
                options={options}
                selected={item.choice && item.choice !== '' ? item.choice : null}
                onChoose={(choice) => patch(index, { choice, ...(optionFlagged(question, choice) ? { flagged: true } : {}) })}
                disabled={disabled}
                accessibilityLabel={`Choice for item ${name}`}
                testID={`${testID}-item-${name}-tiles`}
              />
            ) : null}

            {timed
              ? options.map((option, at) => {
                  const check = checks[option] ?? { checked: false, timestamp: '' };
                  return (
                    <CheckRow
                      key={option}
                      label={option}
                      description={check.checked && check.timestamp !== '' ? `Date & time ${check.timestamp}` : undefined}
                      value={check.checked}
                      disabled={disabled}
                      onChange={(on) => patch(index, { checks: { ...checks, [option]: { checked: on, timestamp: on ? timedStamp(new Date()) : '' } } })}
                      testID={`${testID}-item-${name}-check-${String(at)}`}
                    />
                  );
                })
              : null}
            {timed ? (
              // As the website does: every tick gets its own time, one second apart.
              <LinkButton
                label={allChecked ? UNCHECK_ALL_WORD : CHECK_ALL_WORD}
                icon="check"
                size="sm"
                disabled={disabled || options.length === 0}
                onPress={() => {
                  const now = Date.now();
                  const next: Record<string, { checked: boolean; timestamp: string }> = {};
                  options.forEach((option, at) => {
                    next[option] = allChecked ? { checked: false, timestamp: '' } : { checked: true, timestamp: timedStamp(new Date(now + at * 1000)) };
                  });
                  patch(index, { checks: next });
                }}
                testID={`${testID}-item-${name}-all`}
              />
            ) : null}

            <EvidenceArea
              photos={runner.photosOf(question, index)}
              notes=""
              showNote={false}
              onNote={() => undefined}
              onAdd={(image) => settle(runner.queue.addPhoto(image, question.id ?? 0, index))}
              onDelete={(photo) => settle(runner.deletePhoto(photo))}
              onRemove={(photo) => settle(runner.deletePhoto(photo))}
              onRetry={(photo) => settle(runner.retryPhoto(photo))}
              onAnnotate={onAnnotate}
              readOnly={disabled}
              need={false}
              onCaptured={onFlash}
              testID={`${testID}-item-${name}-photos`}
            />

            {items.length > 1 ? (
              <LinkButton
                label={REMOVE_ITEM_LABEL}
                icon="x"
                size="sm"
                accessibilityLabel={`Remove item ${name}`}
                disabled={disabled}
                onPress={() => {
                  const rest = items.filter((_item, at) => at !== index);
                  set(rest.length > 0 ? rest : [blankItem(question.type)], index);
                }}
                testID={`${testID}-item-${name}-remove`}
              />
            ) : null}
          </View>
        );
      })}
      <Button label={ADD_ITEM_LABEL} icon="plus" variant="secondary" disabled={disabled} onPress={() => set([...items, blankItem(question.type)])} testID={`${testID}-add`} />
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { letterSpacing: 0.65 },
  required: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  noteCard: { padding: 16 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 8, marginLeft: -12 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, minHeight: 44, flexWrap: 'wrap' },
  savedState: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  flagged: { alignSelf: 'flex-start' },
  savedText: { flexShrink: 1 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1 },
  errorText: { flexShrink: 1 },
  signatureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  signature: { width: 120, height: 48 },
  grow: { flex: 1 },
  scale: { flexDirection: 'row', justifyContent: 'space-between' },
  item: { borderWidth: 1 },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
