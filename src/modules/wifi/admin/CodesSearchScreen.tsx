import React, { useState } from 'react';
import { View } from 'react-native';
import { keepPreviousData } from '@tanstack/react-query';

import { isApiError, type ApiMeta } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import {
  Avatar,
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Pill,
  Row,
  Screen,
  SearchField,
  Section,
  SkeletonRow,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { searchCodes } from './api';
import { CODE_LIST_LIMIT, SEARCH_DEBOUNCE_MS, WIFI_ADMIN_CAP } from './constants';
import { codeRowLabel, devicesOnlineText, personMeta } from './format';
import { wifiAdminKeys } from './keys';
import { leave, openUserCode } from './navigation';
import type { AdminCodeRow } from './types';
import { useDebouncedValue } from './useDebouncedValue';

/** The inset of a row's separator: past the 44 pt picture (the kit's rule for a row with an avatar). */
const AVATAR_INSET = 72;

function CodeRowItem({ row }: { row: AdminCodeRow }) {
  return (
    <Row
      testID={`wifi-code-row-${row.id}`}
      leading={<Avatar name={row.person.name} uri={row.person.avatarUrl} size={44} />}
      title={row.person.name}
      subtitle={`${personMeta(row.person)}\n${devicesOnlineText(row.devicesOnline)}`}
      trailing={
        <Pill
          testID={`wifi-code-lock-${row.id}`}
          label={row.macLock ? 'MAC lock on' : 'MAC lock off'}
          icon={row.macLock ? 'lock' : 'slash'}
          tone={row.macLock ? 'teal' : 'grey'}
        />
      }
      separatorInset={AVATAR_INSET}
      accessibilityLabel={codeRowLabel(row)}
      accessibilityHint="Opens this person's WiFi code"
      onPress={() => openUserCode({ staffId: row.person.staffId, name: row.person.name, department: row.person.department })}
    />
  );
}

/**
 * `/m/wifi/admin` (WIFI-06): the staff WiFi codes. A search field (the query goes to the server 300 ms after the last key) over the
 * people the approver may look up: name, staff ID, department, how many devices are online and whether the MAC lock is on. A row opens
 * that person's code screen. With nothing typed it lists the most recent changes (the server gives at most 50).
 *
 * The list never holds a code: the rows are read without it. The results are kept in memory only, not on the disk, and are dropped
 * when the screen closes (`persist: false`, `gcTime: 0`). A person without `wifi.admin`, or a 403, sees the no-access state.
 */
export function CodesSearchScreen() {
  const canAdmin = useCan(WIFI_ADMIN_CAP);
  if (!canAdmin) {
    return (
      <Screen testID="wifi-codes-screen" navBar={<NavBar title="Staff WiFi codes" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}>
        <Group>
          <ForbiddenState testID="wifi-codes-forbidden" action={{ label: 'Go back', onPress: leave }} />
        </Group>
      </Screen>
    );
  }
  return <CodesSearch />;
}

function CodesSearch() {
  const { space } = useTheme();
  const online = useIsOnline();
  const [text, setText] = useState('');
  const q = useDebouncedValue(text.trim(), SEARCH_DEBOUNCE_MS);

  const query = useApiQuery<AdminCodeRow[], ApiMeta, AdminCodeRow[]>(wifiAdminKeys.codes(q), ({ signal }) => searchCodes(q, signal), {
    // Rows of other people: memory only, and out of memory once this screen has gone.
    persist: false,
    gcTime: 0,
    select: (page) => page.data,
    placeholderData: keepPreviousData,
  });

  const rows = query.data;
  const forbidden = rows === undefined && isApiError(query.error) && query.error.isForbidden();
  const paused = rows === undefined && query.fetchStatus === 'paused';
  const searching = q !== '';

  let body: React.ReactNode;
  if (forbidden) {
    body = <ForbiddenState testID="wifi-codes-forbidden" action={{ label: 'Go back', onPress: leave }} />;
  } else if (rows === undefined && (query.isError || paused)) {
    body = (
      <ErrorState
        testID="wifi-codes-error"
        title="Couldn't load WiFi codes"
        error={paused && !query.isError ? { code: 'network', status: 0 } : (query.error as ErrorLike)}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching && !paused}
      />
    );
  } else if (rows === undefined) {
    body = <SkeletonRow testID="wifi-codes-loading" count={6} leading="circle" card />;
  } else if (rows.length === 0) {
    body = (
      <EmptyState
        testID="wifi-codes-empty"
        icon="search"
        tone="fill"
        title={searching ? 'No one matches' : 'No codes yet'}
        message={searching ? 'Try a name, a staff ID or a department.' : 'Codes show up here once people open WiFi access.'}
      />
    );
  } else {
    body = (
      <Section
        title={searching ? 'Results' : 'Recently changed'}
        aside={!searching && rows.length >= CODE_LIST_LIMIT ? `Latest ${CODE_LIST_LIMIT}` : undefined}
      >
        <Card testID="wifi-codes-list">
          {rows.map((row) => (
            <CodeRowItem key={row.id} row={row} />
          ))}
        </Card>
      </Section>
    );
  }

  return (
    <Screen
      testID="wifi-codes-screen"
      navBar={<NavBar testID="wifi-codes-nav" title="Staff WiFi codes" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}
      onRefresh={online ? () => query.refetch().catch(() => undefined) : undefined}
    >
      <Group>
        <View style={{ gap: space.md }}>
          {!online ? <Banner testID="wifi-codes-offline" tone="warn" icon="cloud-off" title="Offline · searching needs a connection" /> : null}
          <SearchField
            testID="wifi-codes-search"
            value={text}
            onChange={setText}
            placeholder="Search by name, staff ID or department"
            accessibilityLabel="Search staff WiFi codes"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      </Group>
      <Group>{body}</Group>
    </Screen>
  );
}
