import React, { useState } from 'react';
import { type View as ViewType } from 'react-native';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  CountUp,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Screen,
  Section,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { isRoundId } from '../api';
import { FilterChips, buildDimensions } from '../components/FilterChips';
import { SectionRow } from '../components/SectionRow';
import { SectionSheet } from '../components/SectionSheet';
import { answersLabel } from '../format';
import { useBlockScreenCapture, useResults, useRound } from '../hooks';
import { leave } from '../navigation';
import { cleanFilters, type ResultFilters, type ResultSection } from '../schemas';

/**
 * Results (SURV-09): the average of every section as a bar with the number written beside it, for everyone or for one
 * department link, gender, level, tenure or language (the filter chips). The filters are query parameters of the request.
 * Pressing a section opens its questions with the 1 to 5 distribution of each. A question nobody answered shows a dash, never
 * 0. There is no masking of small groups (the owner's decision), which is why the export warns about them.
 *
 * The numbers on screen always belong to the filter set the chips show. A filter set that is not loaded yet shows a skeleton
 * under "Loading these filters…", never the previous set's numbers; offline it says to connect (or to clear the filters to
 * see what was loaded earlier), because a paused request would otherwise leave the old numbers under the new chips.
 *
 * Screenshots are blocked and nothing is written to the phone's disk. A notice that somebody answered refreshes this screen
 * while it is open; the portal sends at most one every ten minutes on purpose, so there is no polling here.
 */
export function ResultsScreen({ id }: { id: string }) {
  useBlockScreenCapture();
  const canManage = useCan('survey.manage');
  const online = useIsOnline();
  const { space } = useTheme();

  const [filters, setFilters] = useState<ResultFilters>({});
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [opener, setOpener] = useState<React.RefObject<ViewType | null> | undefined>(undefined);

  const roundQuery = useRound(id, canManage);
  const query = useResults(id, filters, canManage);
  // Never show data that belongs to another filter set (the hook sets no placeholder; this guards a later change to it).
  const results = query.isPlaceholderData ? undefined : query.data;
  const round = roundQuery.data;

  const forbidden = !canManage || (isApiError(query.error) && query.error.isForbidden());
  const missing = canManage && (!isRoundId(id) || (isApiError(query.error) && query.error.isNotFound()));
  const filtered = Object.keys(cleanFilters(filters)).length > 0;
  const picked = results?.sections.find((section) => section.key === pickedKey) ?? null;

  const openSection = (section: ResultSection, from: React.RefObject<ViewType | null>) => {
    setPickedKey(section.key);
    setOpener(from);
    setSheetOpen(true);
  };

  const navBar = (
    <NavBar
      testID="survey-results-nav"
      title="Results"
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
          testID="results-missing"
          icon="chart"
          tone="fill"
          title="This round isn't there any more"
          message="It may have been removed. Go back to the list of surveys."
          action={{ label: 'Go back', onPress: leave }}
        />
      </Group>
    );
  } else if (results === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="results-error"
          title="Couldn't load the results"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (results === undefined && query.fetchStatus === 'paused' && filtered) {
    body = (
      <Group>
        <EmptyState
          testID="results-filter-offline"
          icon="cloud-off"
          tone="fill"
          title="Connect to load these filters"
          message="The answers for these filters aren't on this phone yet. Connect, or clear the filters to see what was loaded earlier."
        />
      </Group>
    );
  } else if (results === undefined && query.fetchStatus === 'paused') {
    body = (
      <Group>
        <ErrorState
          testID="results-offline-empty"
          title="Couldn't load the results"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (results === undefined) {
    body = (
      <Group testID="results-loading">
        {filtered ? (
          <Text testID="results-filter-loading" role="subhead" tone="muted" style={{ marginHorizontal: space.xs, marginBottom: space.sm }}>
            Loading these filters…
          </Text>
        ) : null}
        <Card>
          <SkeletonRow count={5} lines={2} />
        </Card>
      </Group>
    );
  } else {
    body = (
      <>
        <Group>
          <Card padded testID="results-summary">
            <CountUp value={results.total} accessibilityLabel={`${answersLabel(results.total)}${filtered ? ' match these filters' : ' in total'}`} testID="results-total" />
            <Text role="subhead" tone="muted">
              {results.total === 0
                ? filtered
                  ? 'No answers match these filters.'
                  : 'No answers yet.'
                : filtered
                  ? `${results.total === 1 ? 'answer matches' : 'answers match'} these filters`
                  : results.total === 1
                    ? 'answer in total'
                    : 'answers in total'}
            </Text>
          </Card>
        </Group>

        {results.sections.length === 0 ? (
          <Group>
            <EmptyState testID="results-empty" icon="chart" tone="fill" title="No results to show" message="This survey has no scored sections yet." />
          </Group>
        ) : (
          <Group footer="Averages are out of 5. A dash means nobody has answered yet.">
            <Section title="Sections">
              <Card testID="results-sections">
                {results.sections.map((section) => (
                  <SectionRow key={section.key} section={section} separatorInset={16} onPress={openSection} />
                ))}
              </Card>
            </Section>
          </Group>
        )}
      </>
    );
  }

  return (
    <>
      <Screen testID="survey-results-screen" navBar={navBar} onRefresh={forbidden || missing ? undefined : () => Promise.all([query.refetch(), roundQuery.refetch()])}>
        {!forbidden && !missing && !online ? (
          <Group>
            <Banner
              testID="results-offline"
              tone="warn"
              icon="cloud-off"
              title="Offline · results can't be refreshed"
              message={results !== undefined ? 'You are looking at what was loaded earlier.' : undefined}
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

      {forbidden || missing || results === undefined ? null : (
        <SectionSheet
          visible={sheetOpen}
          section={picked}
          questions={results.questions}
          links={results.links}
          opener={opener}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </>
  );
}
