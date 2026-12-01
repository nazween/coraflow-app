import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useFormState, useWatch, type Control } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import { Banner, Button, Field, Segmented, Sheet, Stepper, Switch, Text, confirm, haptic, toast, useTheme, type SheetProps } from '@/ui';

import { TeamBadge, STATUS_LOOK, sideName, sideTeam, whenText, type FlagHeaders, type LeagueMatch, type LeagueState, type TeamIndex } from '../../shared';
import { updateMatch } from '../api';
import { handleLeagueConflict } from '../conflict';
import { applyWriteAnswer, reportFailure, toastForAnswer, useSingleFlight } from '../hooks';
import {
  SHOOTOUT_HINT,
  formValuesOf,
  isKnockout,
  matchFormSchema,
  matchPatch,
  maskDate,
  maskTime,
  showExtraTime,
  showPenalties,
  statusChoices,
  type MatchFormValues,
  type MatchResend,
} from '../match';
import { VENUE_MAX } from '../schemas';
import { FieldNote } from './FieldNote';
import { ReasonSheet } from './ReasonSheet';

export interface MatchEditorProps {
  /** The match as it is in the league now. The sheet keeps its own copy, which a stale answer replaces. */
  match: LeagueMatch;
  teams: TeamIndex;
  headers: FlagHeaders;
  /** The row that was pressed; screen reader focus returns to it when the sheet closes. */
  opener?: SheetProps['opener'];
  /** Reads the league again and answers its state, or `null` when it could not be read. Used after a stale answer. */
  reload: () => Promise<LeagueState | null>;
  /** The match was saved, or the person closed the sheet. The screen stops rendering the editor. */
  onClose: () => void;
}

type Step = 'form' | 'reason';

/** What an override needs to be sent again: the values, and what the first try already added to the body. */
interface PendingOverride {
  message: string;
  values: MatchFormValues;
  resend: MatchResend;
}

const STALE_TITLE = 'Someone else changed this match';

/** Server field names the sheet shows next to a control. Any other field goes in the note at the top. */
const KICKOFF_FIELDS = ['kickoff_at'];
const SCORE_FIELDS = ['home_score', 'away_score'];
const PENALTY_FIELDS = ['home_penalties', 'away_penalties'];

function firstMessages(fields: Record<string, string[]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, messages] of Object.entries(fields)) {
    if (messages.length > 0) out[name] = messages[0];
  }
  return out;
}

/**
 * The match editor (NL-05): a large sheet with the status, the scores, extra time and penalties, the kick-off and the venue,
 * and "Save match", which sends `PATCH /league/matches/{id}` with the version of the match the person saw.
 *
 * What the server can answer, and what the sheet does:
 *  - 200: the answer's state replaces the cached league (no second request), a toast says what was saved, the sheet closes.
 *  - 409 `stale`: someone else changed the match. The sheet says so, reads the league again and shows the fresh values.
 *  - 409 `confirm_overwrite`: a confirmed result would be replaced. A confirm asks; a yes sends again with `confirm_overwrite`.
 *  - 409 `override_required`: the knockout has begun. A reason sheet asks (5 or more characters) and the same values are sent
 *    again with `override_reason`. Cancelling it returns to the form with everything still typed.
 *  - 409 with another reason: its sentence in a toast. 422: the server's messages next to the controls.
 *
 * The form lives here, in the owner, and the sheets only draw it, so what was typed survives the trip to the reason sheet
 * (one sheet is open at a time, so the form sheet steps aside while the reason sheet is up).
 */
export function MatchEditor({ match, teams, headers, opener, reload, onClose }: MatchEditorProps) {
  const client = useQueryClient();
  const online = useIsOnline();
  const knockout = isKnockout(match);
  const [current, setCurrent] = useState(match);
  const currentRef = useRef(match);
  const [step, setStep] = useState<Step>('form');
  const stepRef = useRef<Step>('form');
  const [pending, setPending] = useState<PendingOverride | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const { busy, run } = useSingleFlight();

  const resolver = useMemo(() => zodResolver(matchFormSchema(match.stage)), [match.stage]);
  const form = useForm<MatchFormValues>({ resolver, defaultValues: formValuesOf(match) });

  const goStep = (next: Step) => {
    stepRef.current = next;
    setStep(next);
  };

  /** Reads the league again after a stale answer and puts the fresh values on the sheet. */
  const showFreshValues = async (): Promise<void> => {
    goStep('form');
    haptic('warning');
    const state = await reload();
    const fresh = state?.matches.find((item) => item.id === currentRef.current.id) ?? null;
    if (fresh === null) {
      setStaleNotice("We couldn't load the latest values. Close this sheet and open the match again.");
      return;
    }
    currentRef.current = fresh;
    setCurrent(fresh);
    form.reset(formValuesOf(fresh));
    setStaleNotice('The latest values are on screen. Check them and save again.');
  };

  /** One send. `resend` is what an earlier answer asked for. Every refusal ends up in front of the person. */
  const attempt = async (values: MatchFormValues, resend: MatchResend): Promise<void> => {
    setServerErrors({});
    try {
      const answer = await updateMatch(currentRef.current.id, matchPatch(currentRef.current, values, resend));
      applyWriteAnswer(client, answer);
      haptic('success');
      toastForAnswer(answer, 'Match saved');
      onClose();
    } catch (error) {
      const handled = await handleLeagueConflict(error, {
        onStale: showFreshValues,
        onConfirmOverwrite: async (conflict) => {
          const replace = await confirm({
            title: 'Replace the confirmed result?',
            message: `${conflict.message} The table and knockout places will be recalculated.`,
            confirmLabel: 'Replace result',
            opener,
          });
          if (replace) await attempt(values, { ...resend, confirm_overwrite: true });
        },
        onOverrideRequired: (conflict) => {
          setPending({ message: conflict.message, values, resend });
          goStep('reason');
        },
        onMessage: (conflict) => {
          haptic('error');
          toast({ message: conflict.message, tone: 'danger' });
        },
      });
      if (handled) return;

      if (isApiError(error) && error.isValidation() && Object.keys(error.fields).length > 0) {
        // The server's messages go next to the controls; from the reason sheet the person goes back to the form to read them.
        haptic('error');
        goStep('form');
        setServerErrors(firstMessages(error.fields));
        return;
      }
      reportFailure(client, error);
    }
  };

  // The submit handler is made when the button is pressed, not while rendering: it reads the match's current version.
  const send = () => requireOnline(() => void run(() => form.handleSubmit((values) => attempt(values, {}))()), { toast });

  const home = sideName(current, 'home', teams);
  const away = sideName(current, 'away', teams);

  return (
    <>
      <Sheet
        visible={step === 'form'}
        onClose={() => {
          // Another sheet taking this one's place is not the person closing it.
          if (stepRef.current === 'form') onClose();
        }}
        title={`${home} v ${away}`}
        subtitle={`${current.label} · ${whenText(current)}`}
        detents={['large']}
        opener={opener}
        // While a save is out the sheet stays: its answer (a reason to give, fresh values, a field's message) needs it.
        dismissible={!busy}
      >
        <MatchForm
          control={form.control}
          match={current}
          teams={teams}
          headers={headers}
          knockout={knockout}
          staleNotice={staleNotice}
          serverErrors={serverErrors}
          busy={busy}
          online={online}
          onSave={send}
        />
      </Sheet>

      <ReasonSheet
        visible={step === 'reason'}
        title="Qualification is locked"
        message={pending?.message}
        confirmLabel="Override and save"
        destructive
        busy={busy}
        opener={opener}
        onClose={() => goStep('form')}
        onSubmit={(reason) => {
          if (pending === null) return;
          requireOnline(() => void run(() => attempt(pending.values, { ...pending.resend, override_reason: reason })), { toast });
        }}
      />
    </>
  );
}

interface MatchFormProps {
  control: Control<MatchFormValues>;
  match: LeagueMatch;
  teams: TeamIndex;
  headers: FlagHeaders;
  knockout: boolean;
  staleNotice: string | null;
  serverErrors: Record<string, string>;
  busy: boolean;
  online: boolean;
  onSave: () => void;
}

/** The body of the sheet. It follows the form itself (`useWatch`), so typing does not redraw the owner. */
function MatchForm({ control, match, teams, headers, knockout, staleNotice, serverErrors, busy, online, onSave }: MatchFormProps) {
  const { space } = useTheme();
  const values = useWatch({ control });
  const { errors, isDirty } = useFormState({ control });

  const status = values.status ?? 'upcoming';
  const scored = status === 'live' || status === 'completed';
  const extraTimeShown = showExtraTime({ status }, knockout);
  const penaltiesShown = showPenalties({ status, extra_time: values.extra_time === true }, knockout);
  const undecided = knockout && (match.home_team_id === null || match.away_team_id === null);

  const placed = new Set<string>(['status', ...KICKOFF_FIELDS, 'venue',...(scored ? SCORE_FIELDS : []), ...(penaltiesShown ? PENALTY_FIELDS : [])]);
  const elsewhere = Object.entries(serverErrors)
    .filter(([name]) => !placed.has(name))
    .map(([, message]) => message);

  const options = statusChoices(match).map((value) => ({ value, label: STATUS_LOOK[value].label }));

  return (
    <View style={{ gap: space.lg }}>
      {staleNotice !== null ? (
        <Banner testID="league-match-stale" tone="warn" icon="refresh" title={STALE_TITLE} message={staleNotice} />
      ) : null}
      {elsewhere.length > 0 ? (
        <Banner testID="league-match-errors" tone="danger" title="Check the match" message={elsewhere.join(' ')} />
      ) : null}
      {undecided ? (
        <Banner
          testID="league-match-undecided"
          tone="warn"
          icon="info"
          title="Both teams are not decided yet"
          message="A result can be entered once the league decides who plays."
        />
      ) : null}

      <View>
        <Controller
          control={control}
          name="status"
          render={({ field }) => (
            <Segmented testID="league-match-status" accessibilityLabel="Match status" options={options} value={field.value} onChange={(next) => field.onChange(next)} />
          )}
        />
        <FieldNote
          testID="league-match-status-note"
          error={errors.status?.message ?? serverErrors.status}
          hint={status === 'live' ? 'Live scores show as provisional and do not count in the table.' : undefined}
        />
      </View>

      {scored ? (
        <View>
          <SidePair control={control} fields={['home_score', 'away_score']} match={match} teams={teams} headers={headers} noun="goal" disabled={!online || busy} />
          <FieldNote
            testID="league-match-score-error"
            error={errors.home_score?.message ?? errors.away_score?.message ?? serverErrors.home_score ?? serverErrors.away_score}
          />
        </View>
      ) : null}

      {extraTimeShown ? (
        <View>
          <Controller
            control={control}
            name="extra_time"
            render={({ field }) => (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: space.hit, paddingVertical: space.xs }}>
                <View style={{ flex: 1 }}>
                  <Text role="body">Went to extra time</Text>
                  <Text role="caption" tone="muted">
                    The score above includes extra time.
                  </Text>
                </View>
                <Switch testID="league-match-extra-time" accessibilityLabel="Extra time" value={field.value} onChange={field.onChange} disabled={!online || busy} />
              </View>
            )}
          />
          <FieldNote
            testID="league-match-extra-time-note"
            error={errors.extra_time?.message}
            hint={
              !penaltiesShown && status === 'completed' && values.home_score !== undefined && values.home_score === values.away_score
                ? SHOOTOUT_HINT
                : undefined
            }
          />
        </View>
      ) : null}

      {penaltiesShown ? (
        <View>
          <Text role="caption" tone="muted" style={{ marginBottom: space.sm, marginHorizontal: space.xs }}>
            Penalty shoot-out
          </Text>
          <SidePair control={control} fields={['home_penalties', 'away_penalties']} match={match} teams={teams} headers={headers} noun="penalty" disabled={!online || busy} />
          <FieldNote
            testID="league-match-penalty-error"
            error={errors.home_penalties?.message ?? errors.away_penalties?.message ?? serverErrors.home_penalties ?? serverErrors.away_penalties}
            hint="Only used when a finished game is level after extra time."
          />
        </View>
      ) : null}

      <View style={{ gap: space.xs }}>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Controller
            control={control}
            name="kickoff_date"
            render={({ field, fieldState }) => (
              <Field
                ref={field.ref}
                testID="league-match-kickoff-date"
                style={{ flex: 3 }}
                label="Kick-off date"
                placeholder="DD-MM-YYYY"
                value={field.value}
                onChange={(text) => field.onChange(maskDate(text))}
                onBlur={field.onBlur}
                error={fieldState.error?.message ?? serverErrors.kickoff_at}
                keyboardType="number-pad"
                maxLength={10}
                disabled={!online || busy}
                hint="Maldives time"
              />
            )}
          />
          <Controller
            control={control}
            name="kickoff_time"
            render={({ field, fieldState }) => (
              <Field
                ref={field.ref}
                testID="league-match-kickoff-time"
                style={{ flex: 2 }}
                label="Time"
                placeholder="HH:MM"
                value={field.value}
                onChange={(text) => field.onChange(maskTime(text))}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                keyboardType="number-pad"
                maxLength={5}
                disabled={!online || busy}
              />
            )}
          />
        </View>
        <Controller
          control={control}
          name="venue"
          render={({ field, fieldState }) => (
            <Field
              ref={field.ref}
              testID="league-match-venue"
              label="Venue"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message ?? serverErrors.venue}
              maxLength={VENUE_MAX}
              autoCapitalize="sentences"
              returnKeyType="done"
              disabled={!online || busy}
            />
          )}
        />
      </View>

      <Button
        testID="league-match-save"
        label="Save match"
        loading={busy}
        loadingLabel="Saving…"
        disabled={!online || !isDirty}
        block
        onPress={onSave}
      />
    </View>
  );
}

/** Two counters side by side, each under its team: the goals, or the penalties. */
function SidePair({
  control,
  fields,
  match,
  teams,
  headers,
  noun,
  disabled,
}: {
  control: Control<MatchFormValues>;
  fields: readonly ['home_score', 'away_score'] | readonly ['home_penalties', 'away_penalties'];
  match: LeagueMatch;
  teams: TeamIndex;
  headers: FlagHeaders;
  noun: string;
  disabled: boolean;
}) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.lg }}>
      {(['home', 'away'] as const).map((side, index) => {
        const name = sideName(match, side, teams);
        const field = fields[index];
        return (
          <View key={side} style={{ flex: 1, gap: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <TeamBadge team={sideTeam(match, side, teams)} size={28} headers={headers} testID={`league-match-badge-${side}`} />
              <Text role="callout" style={{ flexShrink: 1 }}>
                {name}
              </Text>
            </View>
            <Controller
              control={control}
              name={field}
              render={({ field: input }) => (
                <Stepper
                  testID={`league-match-${field.replace('_', '-')}`}
                  value={input.value}
                  onChange={input.onChange}
                  min={0}
                  max={99}
                  label={`${name} ${noun}`}
                  disabled={disabled}
                />
              )}
            />
          </View>
        );
      })}
    </View>
  );
}
