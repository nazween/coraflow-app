import React, { useState } from 'react';
import { View } from 'react-native';

import { useDebouncedCallback } from '@/features/opskit';
import { useCaps } from '@/lib/modules';
import { useApiQuery } from '@/lib/query';
import { EmptyState, ErrorState, ForbiddenState, Group, NavBar, Row, Screen, Section, SearchField, SkeletonRow, Card, useTheme, type ErrorLike, type IconName } from '@/ui';

import type { AuditMeta } from '../api';
import { auditKeys } from '../keys';
import type { SearchKind, SearchResult } from '../schemas';
import { InspectionStatusPill } from './components/InspectionRow';
import { StateFrame } from './components/StateFrame';
import { MIN_SEARCH_LENGTH, fetchSearch } from './data';
import { searchHitStatus, searchHitSubtitle } from './format';
import { isForbiddenError, useGoBack, useOpen } from './hooks';
import { AUDIT_HOME, routeForSearchHit } from './routes';

/** How long the person stops typing before the search is sent. */
export const SEARCH_DEBOUNCE_MS = 300;

/** The groups of the results, in the order they show: what people look for most first. */
export const KIND_GROUPS: readonly { kind: SearchKind; title: string; icon: IconName }[] = [
  { kind: 'inspection', title: 'Inspections', icon: 'clip' },
  { kind: 'action', title: 'Actions', icon: 'tasks' },
  { kind: 'template', title: 'Templates', icon: 'board' },
];

/** The results as groups, by kind, each in the server's order. Kinds with no hit are left out. */
export function groupResults(results: readonly SearchResult[]): { kind: SearchKind; title: string; icon: IconName; hits: SearchResult[] }[] {
  return KIND_GROUPS.map((group) => ({ ...group, hits: results.filter((hit) => hit.type === group.kind) })).filter((group) => group.hits.length > 0);
}

/**
 * Search across CoraAudit (`/m/audit/search`, AUD-73): inspections, actions and templates by what they are called. The search is sent 300 ms
 * after the person stops typing, from two letters up (as on the web), and the hits are grouped by kind; each hit opens the right screen
 * (the runner or the report, an action, a template). Nothing is written to disk and nothing is logged.
 */
export function AuditSearchScreen() {
  const { space } = useTheme();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const caps = useCaps();
  const access = caps.can('audit.access');

  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const commit = useDebouncedCallback((next: string) => setQuery(next.trim()), SEARCH_DEBOUNCE_MS);
  const searching = query.length >= MIN_SEARCH_LENGTH;

  const results = useApiQuery<SearchResult[], AuditMeta, SearchResult[]>(auditKeys.search(query), ({ signal }) => fetchSearch(query, signal), {
    enabled: access && searching,
    persist: false,
    select: (page) => page.data,
  });

  if (!access || (results.isError && isForbiddenError(results.error))) {
    return (
      <StateFrame title="Search" onBack={goBack} testID="audit-search-forbidden-screen">
        <ForbiddenState testID="audit-search-forbidden" />
      </StateFrame>
    );
  }

  const change = (next: string) => {
    setText(next);
    commit(next);
  };

  let body: React.ReactNode;
  if (!searching) {
    body = (
      <EmptyState
        testID="audit-search-hint"
        icon="search"
        tone="fill"
        title="Search CoraAudit"
        message={`Type at least ${MIN_SEARCH_LENGTH} letters to look for an inspection, an action or a template.`}
      />
    );
  } else if (results.data === undefined && results.isError) {
    body = <ErrorState testID="audit-search-error" title="Couldn't search" error={results.error as ErrorLike} onRetry={() => void results.refetch()} retrying={results.isRefetching} />;
  } else if (results.data === undefined && results.fetchStatus === 'paused') {
    body = <ErrorState testID="audit-search-offline" title="Couldn't search" error={{ code: 'network' }} onRetry={() => void results.refetch()} />;
  } else if (results.data === undefined) {
    body = <SkeletonRow testID="audit-search-loading" count={4} leading="square" card />;
  } else if (results.data.length === 0) {
    body = <EmptyState testID="audit-search-empty" icon="search" tone="fill" title="No results" message={`Nothing in CoraAudit matches "${query}".`} />;
  } else {
    body = (
      <View testID="audit-search-results">
        {groupResults(results.data).map((group) => (
          <View key={group.kind} style={{ marginBottom: space.xxl }}>
            <Section title={group.title} testID={`audit-search-group-${group.kind}`} />
            <Card>
              {group.hits.map((hit, index) => {
                // An inspection shows its status as a pill with an icon and a word, as it does in the lists.
                const status = searchHitStatus(hit);
                const subtitle = searchHitSubtitle(hit);
                return (
                  <Row
                    key={`${hit.url}-${index}`}
                    testID={`audit-search-hit-${group.kind}-${index}`}
                    icon={group.icon}
                    title={hit.title}
                    subtitle={subtitle ?? undefined}
                    trailing={status ? <InspectionStatusPill status={status} testID={`audit-search-status-${group.kind}-${index}`} /> : undefined}
                    accessibilityHint={`Opens the ${group.kind}`}
                    onPress={() => open(routeForSearchHit(hit))}
                  />
                );
              })}
            </Card>
          </View>
        ))}
      </View>
    );
  }

  return (
    <Screen
      testID="audit-search"
      navBar={<NavBar testID="audit-search-nav" title="Search CoraAudit" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <Group>
        <SearchField
          testID="audit-search-field"
          value={text}
          onChange={change}
          placeholder="Search inspections, templates, actions"
          accessibilityLabel="Search CoraAudit"
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={100}
          style={{ marginBottom: space.lg }}
        />
        {body}
      </Group>
    </Screen>
  );
}
