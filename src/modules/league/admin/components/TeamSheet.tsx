import React, { useRef } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import { Banner, Button, ChipGroup, Field, Sheet, Text, haptic, toast, useTheme, type SheetProps } from '@/ui';

import { TeamBadge, type FlagHeaders, type LeagueState, type LeagueTeam } from '../../shared';
import { removeTeamLogo, updateTeam, uploadTeamLogo } from '../api';
import { handleLeagueConflict } from '../conflict';
import { applyWriteAnswer, reportFailure, toastForAnswer, useSingleFlight } from '../hooks';
import { TEAM_NAME_MAX, teamFormSchema, type TeamFormValues } from '../schemas';
import { countryOptions, nameAfterCountryPick, teamPatch } from '../team';
import { LOGO_LIMIT, limitHint } from '../upload';
import { PictureActions } from './PictureActions';
import { usePictureFlow } from './usePictureFlow';

export interface TeamSheetProps {
  /** The team as the league holds it now: its logo changes under the open sheet after an upload. */
  team: LeagueTeam;
  state: LeagueState;
  headers: FlagHeaders;
  opener?: SheetProps['opener'];
  /** The team was saved, or the person closed the sheet. */
  onClose: () => void;
}

/**
 * The team editor (NL-06, NL-07): the name, the country and the logo of one team, in a large sheet.
 *
 * The country is picked from `state.countries` (the editors' list); a country another team plays as is shown with that
 * team's letter and cannot be chosen again. Picking a country names the team after it unless a name was typed. "Save team"
 * sends the name and the country. The logo is uploaded or removed on its own, at once, and the sheet stays open with the new
 * logo. When the picks are locked (409 `teams_locked`) the server's sentence is shown.
 */
export function TeamSheet({ team, state, headers, opener, onClose }: TeamSheetProps) {
  // The requests live here, above the sheet, so the sheet cannot be closed while one is out: its answer (a refusal, a
  // field's message) needs the sheet to be shown on.
  const flight = useSingleFlight();
  const pictures = usePictureFlow(opener);
  return (
    <Sheet
      visible
      onClose={onClose}
      title={team.name || `Team ${team.code}`}
      subtitle={`Team ${team.code}`}
      detents={['large']}
      opener={opener}
      dismissible={!flight.busy && !pictures.busy}
    >
      <TeamForm team={team} state={state} headers={headers} opener={opener} onClose={onClose} flight={flight} pictures={pictures} />
    </Sheet>
  );
}

interface TeamFormProps extends TeamSheetProps {
  flight: ReturnType<typeof useSingleFlight>;
  pictures: ReturnType<typeof usePictureFlow>;
}

function TeamForm({ team, state, headers, onClose, flight, pictures }: TeamFormProps) {
  const client = useQueryClient();
  const online = useIsOnline();
  const { space } = useTheme();
  const { busy, run } = flight;
  const autoName = useRef<string | null>(null);
  const locked = state.tournament.teams_locked;

  const { control, handleSubmit, setValue, getValues, setError, formState } = useForm<TeamFormValues>({
    resolver: zodResolver(teamFormSchema),
    defaultValues: { name: team.name, country_code: team.country_code ?? '' },
  });

  const countries = countryOptions(state, team.id);
  const options = [
    { value: '', label: 'No country' },
    ...countries.map((country) => ({
      value: country.code,
      label: country.takenBy ? `${country.name} (Team ${country.takenBy})` : country.name,
      disabled: country.takenBy !== null,
      accessibilityLabel: country.takenBy ? `${country.name}, already played by Team ${country.takenBy}` : country.name,
    })),
  ];

  const pick = (next: string, onChange: (value: string) => void) => {
    const name = nameAfterCountryPick({
      team,
      currentName: getValues('name'),
      nextCountry: next,
      countries: state.countries,
      autoName: autoName.current,
    });
    if (name !== getValues('name')) {
      autoName.current = name;
      setValue('name', name, { shouldDirty: true });
    }
    onChange(next);
  };

  const save = handleSubmit(async (values) => {
    try {
      const answer = await updateTeam(team.id, teamPatch(values));
      applyWriteAnswer(client, answer);
      haptic('success');
      toastForAnswer(answer, 'Team saved');
      onClose();
    } catch (error) {
      const handled = await handleLeagueConflict(error, {
        onMessage: (conflict) => {
          haptic('error');
          toast({ message: conflict.message, tone: 'danger' });
        },
      });
      if (handled) return;
      if (isApiError(error) && error.isValidation() && (error.fieldError('name') || error.fieldError('country_code'))) {
        haptic('error');
        const name = error.fieldError('name');
        const country = error.fieldError('country_code');
        if (name) setError('name', { type: 'server', message: name });
        if (country) setError('country_code', { type: 'server', message: country });
        return;
      }
      reportFailure(client, error);
    }
  });

  const send = () => requireOnline(() => void run(() => save()), { toast });
  const frozen = !online || locked;

  return (
    <View style={{ gap: space.lg }}>
      {locked ? (
        <Banner
          testID="league-team-locked"
          tone="warn"
          icon="lock"
          title="Team picks are locked"
          message={state.tournament.teams_locked_label ?? 'Names, countries and logos can no longer change.'}
        />
      ) : null}

      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="league-team-name"
            label="Team name"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            maxLength={TEAM_NAME_MAX}
            autoCapitalize="words"
            returnKeyType="done"
            disabled={frozen}
          />
        )}
      />

      <Controller
        control={control}
        name="country_code"
        render={({ field, fieldState }) => (
          <View>
            <Text role="caption" tone="muted" style={{ marginBottom: space.sm, marginHorizontal: space.xs }}>
              COUNTRY (FLAG)
            </Text>
            <ChipGroup
              testID="league-team-country"
              accessibilityLabel="Country"
              options={options}
              value={field.value}
              onChange={(next) => pick(next, field.onChange)}
              disabled={frozen}
            />
            {fieldState.error ? (
              <Text role="caption" tone="danger" style={{ marginTop: space.sm, marginHorizontal: space.xs }}>
                {fieldState.error.message}
              </Text>
            ) : null}
            <Text role="caption" tone="muted" style={{ marginTop: space.sm, marginHorizontal: space.xs }}>
              Each country plays as one team. The team takes its flag and, unless you type another, its name.
            </Text>
          </View>
        )}
      />

      <Button
        testID="league-team-save"
        label="Save team"
        loading={busy}
        loadingLabel="Saving…"
        disabled={frozen || !formState.isDirty}
        block
        onPress={send}
      />

      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <TeamBadge team={team} prefer="logo" size={56} headers={headers} testID="league-team-logo-preview" />
          <View style={{ flex: 1 }}>
            <Text role="body">Team logo</Text>
            <Text role="caption" tone="muted">
              {team.logo_url ? 'Shown instead of the flag on the posters and in the table.' : 'No logo yet. The flag is shown.'}
            </Text>
          </View>
        </View>
        <PictureActions
          testID="league-team-logo"
          hint={limitHint(LOGO_LIMIT)}
          pickLabel={team.logo_url ? 'Replace logo' : 'Upload logo'}
          removeLabel={team.logo_url ? 'Remove logo' : undefined}
          busy={pictures.busy}
          disabled={frozen}
          onPick={() => pictures.choose(LOGO_LIMIT, (form) => uploadTeamLogo(team.id, form), 'Logo uploaded')}
          onRemove={() =>
            pictures.remove({
              title: 'Remove this logo?',
              message: 'The file stays on the server and the change is recorded in the change log.',
              confirmLabel: 'Remove',
              send: () => removeTeamLogo(team.id),
              fallback: 'Logo removed',
            })
          }
        />
      </View>
    </View>
  );
}
