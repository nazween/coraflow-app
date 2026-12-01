import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { requireOnline } from '@/lib/net';
import { Banner, Button, Card, Group, Section, Text, confirm, haptic, toast, useTheme } from '@/ui';

import { reseed } from '../api';
import { handleLeagueConflict } from '../conflict';
import { applyWriteAnswer, reportFailure, toastForAnswer, useSingleFlight } from '../hooks';
import type { AdminView } from './AdminFrame';
import { ReasonSheet } from './ReasonSheet';

export interface ReseedSectionProps {
  view: AdminView;
  /** Another write is out: the button cannot be pressed. */
  busy: boolean;
}

export const RESEED_WARNING =
  'The current 1st, 2nd and 3rd take the knockout seats. Any knockout game whose teams change loses its result.';

/**
 * Reseed the knockout (NL-11): seeds the semifinal and the final from the final league table. It cannot be taken back from
 * here, so it goes in two steps: a destructive confirm that says what is lost, then a reason (5 to 500 characters) that goes
 * in the change log. The server answers 409 `not_ready` when the league is not over or a tie still decides who qualifies;
 * its sentence is shown in a note on this section until the person tries again.
 */
export function ReseedSection({ view, busy: otherBusy }: ReseedSectionProps) {
  const { state, online } = view;
  const { space } = useTheme();
  const client = useQueryClient();
  const { busy, run } = useSingleFlight();
  const button = useRef<View>(null);
  const [asking, setAsking] = useState(false);
  const [notReady, setNotReady] = useState<string | null>(null);

  const start = async () => {
    const agreed = await confirm({
      title: 'Reseed the knockout games?',
      message: RESEED_WARNING,
      confirmLabel: 'Reseed knockout',
      destructive: true,
      opener: button,
    });
    if (agreed) {
      setNotReady(null);
      setAsking(true);
    }
  };

  const send = async (reason: string): Promise<void> => {
    try {
      const answer = await reseed(reason);
      setAsking(false);
      setNotReady(null);
      applyWriteAnswer(client, answer);
      haptic('success');
      toastForAnswer(answer, 'Knockout reseeded');
    } catch (error) {
      const handled = await handleLeagueConflict(error, {
        onMessage: (conflict) => {
          setAsking(false);
          haptic('error');
          if (conflict.reason === 'not_ready') setNotReady(conflict.message);
          else toast({ message: conflict.message, tone: 'danger' });
        },
      });
      if (handled) return;
      if (isApiError(error) && error.isValidation() && error.fieldError('reason')) {
        haptic('error');
        toast({ message: error.fieldError('reason') as string, tone: 'danger' });
        return;
      }
      reportFailure(client, error);
    }
  };

  const leagueOver = state.tournament.league_complete;

  return (
    <Group footer="Seeds the semifinal and the final from the final league table. This can be undone only by entering the results again.">
      <Section title="Reseed the knockout" variant="small">
        {notReady !== null ? (
          <View style={{ marginBottom: space.md }}>
            <Banner
              testID="league-reseed-not-ready"
              tone="warn"
              title="Not ready to reseed"
              message={notReady}
              action={{ label: 'Dismiss', onPress: () => setNotReady(null) }}
            />
          </View>
        ) : null}
        <Card padded testID="league-reseed-card">
          <View style={{ gap: space.md }}>
            <Text role="callout" tone="muted" testID="league-reseed-status">
              {leagueOver
                ? 'Every league match is finished. The knockout can be seeded from the final table.'
                : 'The league is still being played. The knockout can be seeded once every league match is finished.'}
            </Text>
            <Button
              ref={button}
              testID="league-reseed"
              label="Reseed knockout"
              variant="danger"
              icon="refresh"
              disabled={!online || busy || otherBusy}
              block
              onPress={() => requireOnline(() => void start(), { toast })}
            />
          </View>
        </Card>
      </Section>

      <ReasonSheet
        visible={asking}
        title="Why reseed the knockout?"
        message="Your reason is kept in the change log."
        confirmLabel="Reseed knockout"
        destructive
        busy={busy}
        opener={button}
        onClose={() => setAsking(false)}
        onSubmit={(reason) => {
          requireOnline(() => void run(() => send(reason)), { toast });
        }}
      />
    </Group>
  );
}
