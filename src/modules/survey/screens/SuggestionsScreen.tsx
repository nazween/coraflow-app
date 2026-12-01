import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Screen,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { isRoundId } from '../api';
import { FilterChips, buildDimensions } from '../components/FilterChips';
import { SuggestionRow } from '../components/SuggestionRow';
import { groupSuggestions } from '../format';
import { useBlockScreenCapture, useRound, useSuggestions } from '../hooks';
import { leave } from '../navigation';
import { cleanFilters, type ResultFilters } from '../schemas';

/**
 * Suggestions (SURV-10): the free-text answers, grouped by question, each with the department it came from and a Pill with
 * the language it was written in. The same five filters as the results narrow them down. Text that holds Thaana letters
 * (Dhivehi) is laid out right to left, row by row, because the words decide the direction, not a setting. The words are shown
 * as written.
 *
 * The rows on screen always belong to the filter set the chips show: a set that is not loaded yet shows a skeleton under
 * "Loading these filters…", and offline it says to connect, never the previous set's rows or a "No suggestions match" that
 * nobody asked the server for.
 *
 * Anyone who may open this reads what colleagues wrote, so screenshots are blocked and nothing is written to the phone's disk.
 */
export function SuggestionsScreen({ id }: { id: string }) {
  useBlockScreenCapture();
  const canManage = useCan('survey.manage');
  const online = useIsOnline();
  const { space } = useTheme();

  const [filters, setFilters] = useState<ResultFilters>({});
  const roundQuery = useRound(id, canManage);
  const query = useSuggestions(id, filters, canManage);
  // Never show rows that belong to another filter set (the hook sets no placeholder; this guards a later change to it).
  const rows = query.isPlaceholderData ? undefined : query.data;
  const round = roundQuery.data;

  const groups = useMemo(() => (rows ? groupSuggestions(rows) : []), [rows]);
  const languages = round?.languages ?? {};

  const forbidden = !canManage || (isApiError(query.error) && query.error.isForbidden());
  const missing = canManage && (!isRoundId(id) || (isApiError(query.error) && query.error.isNotFound()));
  const filtered = Object.keys(cleanFilters(filters)).length > 0;

  const navBar = (
    <NavBar
      testID="survey-suggestions-nav"
      title="Suggestions"
      largeTitle
      subtitle={round?.survey.title}
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (missing) {
    body = (
      <Group>
        <EmptyState
          testID="suggestions-missing"
          icon="comment"
          tone="fill"
          title="This round isn't there any more"
          message="It may have been removed. Go back to the list of surveys."
          action={{ label: 'Go back', onPress: leave }}
        />
      </Group>
    );
  } else if (rows === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="suggestions-error"
          title="Couldn't load the suggestions"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (rows === undefined && query.fetchStatus === 'paused' && filtered) {
    body = (
      <Group>
        <EmptyState
          testID="suggestions-filter-offline"
          icon="cloud-off"
          tone="fill"
          title="Connect to load these filters"
          message="The suggestions for these filters aren't on this phone yet. Connect, or clear the filters to see what was loaded earlier."
        />
      </Group>
    );
  } else if (rows === undefined && query.fetchStatus === 'paused') {
    body = (
      <Group>
        <ErrorState
          testID="suggestions-offline-empty"
          title="Couldn't load the suggestions"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (rows === undefined) {
    body = (
      <Group testID="suggestions-loading">
        {filtered ? (
          <Text testID="suggestions-filter-loading" role="subhead" tone="muted" style={{ marginHorizontal: space.xs, marginBottom: space.sm }}>
            Loading these filters…
          </Text>
        ) : null}
        <Card>
          <SkeletonRow count={5} lines={2} />
        </Card>
      </Group>
    );
  } else if (groups.length === 0) {
    body = (
      <Group>
        <EmptyState
          testID="suggestions-empty"
          icon="comment"
          tone="fill"
          title={filtered ? 'No suggestions match these filters' : 'No suggestions yet'}
          message={filtered ? 'Clear a filter to see more.' : 'What people write in the open questions will show up here.'}
        />
      </Group>
    );
  } else {
    body = (
      <>
        {groups.map((group) => (
          <Group key={group.key}>
            <View testID={`suggestion-group-${group.key}`} style={{ gap: space.sm }}>
              <Text role="subhead" tone="lagoon" accessibilityRole="header" style={{ marginHorizontal: space.xs }}>
                {group.question}
              </Text>
              <Card>
                {group.rows.map((row, index) => (
                  <SuggestionRow
                    key={`${row.department}-${row.language}-${index}`}
                    testID={`suggestion-${group.key}-${index}`}
                    suggestion={row}
                    languages={languages}
                    separatorInset={16}
                  />
                ))}
              </Card>
            </View>
          </Group>
        ))}
      </>
    );
  }

  return (
    <Screen
      testID="survey-suggestions-screen"
      navBar={navBar}
      onRefresh={forbidden || missing ? undefined : () => Promise.all([query.refetch(), roundQuery.refetch()])}
    >
      {!forbidden && !missing && !online ? (
        <Group>
          <Banner
            testID="suggestions-offline"
            tone="warn"
            icon="cloud-off"
            title="Offline · suggestions can't be refreshed"
            message={rows !== undefined ? 'You are looking at what was loaded earlier.' : undefined}
          />
        </Group>
      ) : null}
      {!forbidden && !missing && round ? (
        <Group>
          <FilterChips dimensions={buildDimensions(round)} value={filters} onChange={setFilters} />
        </Group>
      ) : null}
      {body}
    </Screen>
  );
}
