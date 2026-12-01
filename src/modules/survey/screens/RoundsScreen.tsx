import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  Screen,
  SkeletonRow,
  toast,
  type ErrorLike,
} from '@/ui';

import { RoundRow } from '../components/RoundRow';
import { RoundSheet } from '../components/RoundSheet';
import { useBlockScreenCapture, useRounds } from '../hooks';
import { surveyKeys } from '../keys';
import { ROUTES, leave, openRoute } from '../navigation';
import type { Round } from '../schemas';

/**
 * Surveys (SURV-01, SURV-02): every round of the Staff Survey, newest first, with its status and counts, and "+" to start a
 * new one (its department links are copied from the last round). Answering is not here: staff answer on an anonymous web
 * page. Only a person with `survey.manage` sees more than the "no access" card. Starting a round needs a connection; the
 * saved list stays readable offline. Screenshots are blocked and nothing is written to the phone's disk.
 */
export function RoundsScreen() {
  useBlockScreenCapture();
  const canManage = useCan('survey.manage');
  const online = useIsOnline();
  const client = useQueryClient();

  const query = useRounds(canManage);
  const [sheetOpen, setSheetOpen] = useState(false);
  const addButton = useRef<View>(null);

  const rounds = query.data;
  const forbidden = !canManage || (isApiError(query.error) && query.error.isForbidden());

  const handleCreated = (round: Round) => {
    setSheetOpen(false);
    toast({ message: `Started ${round.title}` });
    void invalidateForNotice(client, [[...surveyKeys.list()]]);
    openRoute(ROUTES.round(round.id));
  };

  const navBar = (
    <NavBar
      testID="survey-rounds-nav"
      title="Surveys"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
      trailing={
        forbidden ? undefined : (
          <GlassButton
            ref={addButton}
            testID="round-add"
            icon="plus"
            accessibilityLabel="New round"
            disabled={!online}
            onPress={() => requireOnline(() => setSheetOpen(true), { toast })}
          />
        )
      }
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (rounds === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="rounds-error"
          title="Couldn't load the surveys"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (rounds === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <Group>
        <ErrorState
          testID="rounds-offline-empty"
          title="Couldn't load the surveys"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (rounds === undefined) {
    body = (
      <Group testID="rounds-loading">
        <Card>
          <SkeletonRow count={4} lines={2} />
        </Card>
      </Group>
    );
  } else if (rounds.length === 0) {
    body = (
      <Group>
        <EmptyState
          testID="rounds-empty"
          icon="chart"
          tone="fill"
          title="No survey rounds yet"
          message="Start a round to get a department link and QR code for every team."
          action={online ? { label: 'Start the first round', onPress: () => setSheetOpen(true) } : undefined}
        />
      </Group>
    );
  } else {
    body = (
      <Group footer="Staff answer on an anonymous web page, without signing in.">
        <Card testID="rounds-list">
          {rounds.map((round) => (
            <RoundRow key={round.id} round={round} onPress={(row) => openRoute(ROUTES.round(row.id))} />
          ))}
        </Card>
      </Group>
    );
  }

  const offlineBanner =
    !forbidden && !online ? (
      <Group>
        <Banner
          testID="rounds-offline"
          tone="warn"
          icon="cloud-off"
          title="Offline · surveys can't be changed"
          message={rounds !== undefined ? 'You can still read the saved list.' : undefined}
        />
      </Group>
    ) : null;

  return (
    <>
      <Screen testID="survey-rounds-screen" navBar={navBar} onRefresh={forbidden ? undefined : () => query.refetch()}>
        {offlineBanner}
        {body}
      </Screen>
      {forbidden ? null : (
        <RoundSheet visible={sheetOpen} opener={addButton} onClose={() => setSheetOpen(false)} onCreated={handleCreated} />
      )}
    </>
  );
}
