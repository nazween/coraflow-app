import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { keepPreviousData } from '@tanstack/react-query';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, NavBar, OfflineBanner, Screen, SearchField, useTheme } from '@/ui';

import { fetchPasses } from '../api';
import { FilterSheet, filterCount, type AllFilters } from '../components/FilterSheet';
import { PassRow } from '../components/PassRow';
import { StateFrame } from '../components/StateFrame';
import { HUB_ROUTE, useDebouncedValue, useGoBack, useOpen } from '../hooks';
import { passListKey } from '../keys';
import { useBindExitPassClient } from '../outbox';
import type { ExitPass, PassFilters } from '../types';

export const SEARCH_DEBOUNCE_MS = 300;
export const SEARCH_MAX_LENGTH = 100;

/**
 * Every pass at the resort (EXP-04, the shared `sysadmin` account only): a search over the traveller, the staff ID, the
 * destination and the pass number, and a filter sheet for the stage, the leave type and the two days. The list is the person's
 * to read and is never written to disk (it holds everyone's names).
 */
export function AllPassesScreen() {
  useBindExitPassClient();
  const { space } = useTheme();
  const allowed = useCan('exit_pass.view_all');
  const goBack = useGoBack(HUB_ROUTE);
  const open = useOpen();
  const online = useIsOnline();
  const [text, setText] = useState('');
  const [filters, setFilters] = useState<AllFilters>({});
  const [filtering, setFiltering] = useState(false);
  const q = useDebouncedValue(text, SEARCH_DEBOUNCE_MS).trim();

  const query = useMemo<PassFilters>(() => ({ scope: 'all', q: q || undefined, ...filters }), [q, filters]);
  const narrowed = q !== '' || filterCount(filters) > 0;

  if (!allowed) {
    return (
      <StateFrame title="All passes" onBack={goBack} testID="exit-pass-all-forbidden-screen">
        <ForbiddenState testID="exit-pass-all-forbidden" />
      </StateFrame>
    );
  }

  const count = filterCount(filters);
  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="exit-pass-offline" status="offline" /> : null}
      <SearchField
        testID="exit-pass-all-search"
        value={text}
        onChange={setText}
        placeholder="Search by name, staff ID or destination"
        accessibilityLabel="Search passes"
        maxLength={SEARCH_MAX_LENGTH}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ paddingHorizontal: 0 }}
      />
    </View>
  );

  return (
    <>
      <Screen
        testID="exit-pass-all"
        scroll="list"
        navBar={
          <NavBar
            testID="exit-pass-all-nav"
            title="All passes"
            largeTitle
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={{ label: count > 0 ? `Filter (${count})` : 'Filter', onPress: () => setFiltering(true), testID: 'exit-pass-all-filter' }}
          />
        }
      >
        <CursorList<ExitPass>
          testID="exit-pass-all-list"
          queryKey={passListKey(query)}
          fetchPage={(cursor, signal) => fetchPasses(query, cursor, signal)}
          renderItem={({ item }) => <PassRow pass={item} showPerson onPress={(pass) => open(`${HUB_ROUTE}/${pass.id}`)} />}
          keyExtractor={(pass) => String(pass.id)}
          empty={
            narrowed
              ? { title: 'No passes match', message: 'Try a different search, or clear the filters.', icon: 'search' }
              : { title: 'No passes yet', message: 'Passes show here as people ask for them.', icon: 'exit' }
          }
          errorTitle="Couldn't load the passes"
          header={header}
          queryOptions={{ persist: false, placeholderData: keepPreviousData }}
        />
      </Screen>
      <FilterSheet visible={filtering} value={filters} onClose={() => setFiltering(false)} onApply={setFilters} />
    </>
  );
}
