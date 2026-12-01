import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { UseInfiniteQueryResult } from '@tanstack/react-query';

import { money } from '@/lib/format';
import { isCurrentPeriod } from '@/features/opskit';
import type { ApiInfiniteData } from '@/lib/query';
import {
  Avatar,
  Button,
  Card,
  CountUp,
  EmptyState,
  ErrorState,
  Icon,
  Pill,
  PressableScale,
  SearchField,
  Skeleton,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import type { AdminPageMeta } from '../api';
import { NO_STAFF_MESSAGE, NO_STAFF_TITLE } from '../copy';
import { adminHeaderOf } from '../hooks';
import { chargeCount, isNearLimit, periodWords, spokenMoney } from '../ledgerMath';
import type { StaffSpend } from '../types';

export type AdminQuery = UseInfiniteQueryResult<ApiInfiniteData<StaffSpend, AdminPageMeta>, Error>;

export interface AllStaffPaneProps {
  month: string;
  query: AdminQuery;
  /** What the person has typed (shown at once). */
  text: string;
  onChangeText: (text: string) => void;
  /** What the list was last asked for: the typed text, 300 ms after the last key. */
  search: string;
  onOpenStaff: (row: StaffSpend) => void;
  /** The clock in epoch milliseconds (tests pass one). */
  now?: number;
}

const formatTotal = (value: number) => money(value);

/** What the error card is told when the phone is offline and nothing is saved for this period and search. */
const OFFLINE: ErrorLike = { code: 'network' };

/**
 * The All staff pane (CL-04, ADDITIONS.md 6.3): the total of the period, how many staff have charges (and how many are near their
 * own limit, once every page is loaded), a search by name or staff ID, and one row per person, largest amount first, with the amount,
 * the number of charges and a "Near limit" pill only when the server's `limit_ratio` is 0.8 or more. A row opens that person's charges.
 * While a search is on, the total and the staff count are the server's for the people who match, and the line above them says so.
 * The search field stays on screen through every state, so typing never loses the keyboard.
 */
export function AllStaffPane({ month, query, text, onChangeText, search, onOpenStaff, now }: AllStaffPaneProps) {
  const { space } = useTheme();
  const header = adminHeaderOf(query.data);
  const rows = query.data?.items ?? [];
  const total = query.data?.pages[0]?.meta.total ?? rows.length;
  const allLoaded = query.data !== undefined && !query.hasNextPage;
  const near = allLoaded ? rows.filter((row) => isNearLimit(row.limitRatio)).length : 0;
  const trimmed = search.trim();
  const failed = query.data === undefined && query.isError;
  // Offline with nothing in memory for this period and search (a new key each time): say so instead of a skeleton that never ends.
  const waiting = query.data === undefined && !query.isError && query.fetchStatus === 'paused';

  let body: React.ReactNode;
  if (failed || waiting) {
    body = (
      <ErrorState
        testID="ledger-admin-error"
        title="Couldn't load the staff list"
        error={failed ? (query.error as ErrorLike) : OFFLINE}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined) {
    body = <SkeletonRow testID="ledger-admin-skeleton" count={5} leading="circle" lines={2} card />;
  } else if (rows.length === 0) {
    body =
      trimmed === '' ? (
        <EmptyState testID="ledger-admin-empty" icon="book" tone="fill" title={NO_STAFF_TITLE} message={NO_STAFF_MESSAGE} />
      ) : (
        <EmptyState
          testID="ledger-admin-no-match"
          icon="search"
          tone="fill"
          title={`No one matches “${trimmed}”`}
          message="Try a name or an employee ID."
        />
      );
  } else {
    body = (
      <View style={{ gap: space.md }}>
        <Card separatorInset={72} testID="ledger-admin-list">
          {rows.map((row) => (
            <StaffRow key={row.staffId} row={row} onPress={() => onOpenStaff(row)} />
          ))}
        </Card>
        {query.isFetchNextPageError ? (
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }} testID="ledger-admin-more-error">
            Couldn&apos;t load more staff.
          </Text>
        ) : null}
        {query.hasNextPage ? (
          <Button
            testID="ledger-admin-more"
            variant="secondary"
            label={query.isFetchNextPageError ? 'Try again' : 'Load more'}
            accessibilityHint="Shows the next staff"
            loading={query.isFetchingNextPage}
            loadingLabel="Loading"
            onPress={() => void query.fetchNextPage()}
            block
          />
        ) : null}
        <Text role="caption" tone="muted" testID="ledger-admin-footnote" style={{ marginHorizontal: space.xs }}>
          {`Sorted by amount. Showing ${rows.length} of ${total}.`}
        </Text>
      </View>
    );
  }

  // The server adds up the people who match the search, so the line above its numbers says whom they count.
  const who = trimmed === '' ? 'All staff' : 'Matching staff';

  return (
    <View testID="ledger-all-pane" style={{ gap: space.md }}>
      <Card padded testID="ledger-admin-summary">
        <Text role="caption" tone="muted" testID="ledger-admin-eyebrow">
          {isCurrentPeriod(month, now) ? `${who}, this period` : `${who}, ${periodWords(month)}`}
        </Text>
        {header ? (
          <>
            <CountUp
              testID="ledger-admin-total"
              role="numeralL"
              value={header.totalAmount}
              format={formatTotal}
              style={{ marginTop: 6, marginBottom: 10 }}
            />
            <View style={styles.summaryLine}>
              <Text role="subhead" tone="muted" testID="ledger-admin-count">
                {`${header.staffCount} staff with charges`}
              </Text>
              {near > 0 ? <Pill testID="ledger-admin-near" tone="coral" icon="alert" label={`${near} near limit`} /> : null}
            </View>
          </>
        ) : failed || waiting ? (
          <Text role="subhead" tone="muted" style={{ marginTop: 6 }} testID="ledger-admin-summary-unavailable">
            Not available right now.
          </Text>
        ) : (
          <View style={{ marginTop: 6, gap: 10 }} testID="ledger-admin-summary-skeleton">
            <Skeleton width={190} height={40} />
            <Skeleton width={150} height={14} />
          </View>
        )}
      </Card>

      <SearchField
        testID="ledger-admin-search"
        value={text}
        onChange={onChangeText}
        placeholder="Name or employee ID"
        accessibilityLabel="Search staff"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Text
        role="caption"
        tone="muted"
        accessibilityLiveRegion="polite"
        testID="ledger-admin-matches"
        style={trimmed !== '' && query.data !== undefined && rows.length > 0 ? { marginHorizontal: space.xs } : styles.hidden}
      >
        {trimmed !== '' && query.data !== undefined && rows.length > 0 ? `${total} ${total === 1 ? 'person matches' : 'people match'}` : ''}
      </Text>

      {body}
    </View>
  );
}

interface StaffRowProps {
  row: StaffSpend;
  onPress: () => void;
}

/** One person: the avatar, the name, "TEST0001 · Department · 9 charges", the "Near limit" pill, the amount and a chevron. 72 pt at least. */
function StaffRow({ row, onPress }: StaffRowProps) {
  const { color } = useTheme();
  const title = row.name ?? row.staffId;
  const meta = [row.name ? row.staffId : null, row.department, chargeCount(row.transactionCount)].filter(Boolean).join(' · ');
  const near = isNearLimit(row.limitRatio);
  const spoken = [title, row.name ? row.staffId : null, row.department, chargeCount(row.transactionCount), spokenMoney(row.amount), near ? 'near limit' : null]
    .filter(Boolean)
    .join(', ');

  return (
    <PressableScale
      testID={`ledger-staff-${row.staffId}`}
      scaleTo={1}
      pressedOpacity={1}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Opens their charges for this period"
      style={({ pressed }) => [styles.row, pressed ? { backgroundColor: color.pressed } : null]}
    >
      <Avatar name={title} size={44} />
      <View style={styles.rowText}>
        <Text role="callout">{title}</Text>
        <Text role="caption" tone="muted" tabular>
          {meta}
        </Text>
        {near ? <Pill testID={`ledger-staff-${row.staffId}-near`} tone="coral" icon="alert" label="Near limit" style={styles.pill} /> : null}
      </View>
      <Text role="subhead" tone="lagoon" tabular style={styles.amount}>
        {money(row.amount)}
      </Text>
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  summaryLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  hidden: { height: 0, width: 0, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    paddingVertical: 12,
    paddingStart: 16,
    paddingEnd: 14,
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  pill: { alignSelf: 'flex-start', marginTop: 2 },
  amount: { flexShrink: 0, textAlign: 'right' },
});
