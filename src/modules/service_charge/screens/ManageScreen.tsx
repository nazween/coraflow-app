import React, { useRef, useState, type ComponentProps } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { currentMonth } from '@/features/opskit';
import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';

import { REPLACE_SENTENCE, MonthFormSheet } from '../components/MonthFormSheet';
import { ManagedMonthRow, ROW_SEPARATOR_INSET } from '../components/MonthRow';
import { pageCountOf, pageLabel, totalLabel } from '../format';
import { knowMonths, useCanManage, useManagePage, useMonthWrites } from '../hooks';
import { manageKey } from '../keys';
import { leave } from '../navigation';
import {
  Banner,
  Button,
  Card,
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
  type Sheet,
} from '@/ui';

/** A failure that never reached the server, for the state shown when the phone starts offline. */
const NO_CONNECTION: ErrorLike = { code: 'network', status: 0 };

/** What the form was opened on: a month to change, or null to add one. */
interface FormTarget {
  month: string | null;
  opener: ComponentProps<typeof Sheet>['opener'];
}

/**
 * Manage service charge (SC-03, SC-04, SC-05), for the people who hold `service_charge.manage`.
 *
 * "Add a month" opens the form of a month. Under it every month that was ever recorded, newest first, twelve to a page, each with
 * its amount, its notes, who added it and who last updated it. A press on a month opens the same form on that month, where it can be
 * changed or deleted. Both writes need a connection: nothing of this module waits in an outbox, because a save may tell every staff
 * member about a new amount and that must happen once, from the server.
 *
 * States: a skeleton with the footprint of the rows; the empty state; the error state with Try again; offline, the list that was
 * loaded stays and a banner says so; forbidden for a person who may not manage.
 */
export function ManageScreen() {
  const allowed = useCanManage();
  const online = useIsOnline();
  const writes = useMonthWrites();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<FormTarget | null>(null);
  const list = useManagePage(page, allowed);
  const { space } = useTheme();

  /** This month in the resort, where the form of a new month starts. Read once, when the screen opens. */
  const [startMonth] = useState(() => currentMonth());
  /** When the screen opened: a page of the list read before it (on an earlier visit, or restored from the disk) proves nothing. */
  const [openedAt] = useState(() => Date.now());
  const addRef = useRef<View>(null);
  /** The control the form was opened from: focus goes back to it when the form closes. */
  const opener = useRef<unknown>(null);
  /** The rows that are on screen, by month, so a row can be the control its form goes back to. */
  const rowNodes = useRef(new Map<string, View | null>());

  const rows = list.data?.data;
  const meta = list.data?.meta;
  const pageCount = meta ? pageCountOf(meta.total, meta.per_page) : 1;
  /**
   * Whether the pager may turn to a page: not while a page is on its way or the rows are still the old page's (the label would name
   * one page and the rows show another), and offline only to a page the cache holds, which is then shown as it was loaded.
   */
  const canTurnTo = (target: number) =>
    !list.isFetching && !list.isPlaceholderData && (online || client.getQueryData(manageKey(target)) !== undefined);
  const forbidden = !allowed || (isApiError(list.error) && list.error.isForbidden());

  // A page that ran out of rows (the last month of the last page was deleted, or the list grew shorter elsewhere) gives way to
  // the last page that has rows. The choice is made while rendering, so no frame shows the empty list.
  if (rows && meta && !list.isPlaceholderData && rows.length === 0 && meta.page > pageCount && page !== pageCount) {
    setPage(pageCount);
  }

  // The rows to draw. While the page that was chosen instead is on its way, the answer on screen is the old page's (kept so that
  // nothing flashes); when that one was empty, the list waits rather than saying that there are no months.
  const shown = rows && (rows.length > 0 || !list.isPlaceholderData) ? rows : undefined;

  // The months the form may land on: every page that is loaded, and what those pages prove about a month that is in none of them.
  // Read again on every render, not only when the rows on screen change: a notice or a write marks the pages that are not on screen
  // out of date without changing the rows on screen, and such a page must stop proving anything at once.
  const known = knowMonths(client, shown, openedAt);
  const currency = known.rows[0]?.currency ?? 'USD';

  const navBar = (
    <NavBar testID="service-charge-manage-nav" title="Manage service charge" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState testID="service-charge-manage-forbidden" action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (!shown) {
    body = list.isError ? (
      <Group>
        <ErrorState
          testID="service-charge-manage-error"
          title="Couldn't load the months"
          error={list.error as ErrorLike}
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
      </Group>
    ) : list.fetchStatus === 'paused' ? (
      <Group>
        <ErrorState testID="service-charge-manage-offline-empty" title="Couldn't load the months" error={NO_CONNECTION} onRetry={() => void list.refetch()} />
      </Group>
    ) : (
      <Group testID="service-charge-manage-loading" accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
        <SkeletonRow count={4} lines={2} leading="none" card />
      </Group>
    );
  } else if (shown.length === 0) {
    body = (
      <Group>
        <EmptyState testID="service-charge-manage-empty" icon="coins" tone="fill" title="No months yet" message="Add the first month and its amount shows for every staff member." />
      </Group>
    );
  } else {
    body = (
      <Group>
        <Section title="Months" aside={totalLabel(meta?.total ?? shown.length)} />
        <Card testID="service-charge-manage-list">
          {shown.map((row) => (
            <ManagedMonthRow
              key={row.id}
              ref={(node) => {
                if (node) rowNodes.current.set(row.month, node);
              }}
              month={row}
              separatorInset={ROW_SEPARATOR_INSET}
              disabled={writes.busy}
              onPress={() => {
                opener.current = rowNodes.current.get(row.month) ?? null;
                setForm({ month: row.month, opener });
              }}
            />
          ))}
        </Card>
        {pageCount > 1 ? (
          <View testID="service-charge-pager" style={{ marginTop: space.md, gap: space.sm }}>
            <Text role="subhead" tone="muted" tabular style={{ textAlign: 'center' }}>
              {pageLabel(meta?.page ?? page, pageCount)}
            </Text>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <Button
                testID="service-charge-page-previous"
                label="Previous page"
                variant="secondary"
                size="sm"
                icon="chev-l"
                disabled={page <= 1 || !canTurnTo(page - 1)}
                onPress={() => setPage(page - 1)}
                style={{ flex: 1 }}
              />
              <Button
                testID="service-charge-page-next"
                label="Next page"
                variant="secondary"
                size="sm"
                icon="chev-r"
                disabled={page >= pageCount || !canTurnTo(page + 1)}
                onPress={() => setPage(page + 1)}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : null}
      </Group>
    );
  }

  return (
    <Screen testID="service-charge-manage-screen" navBar={navBar} onRefresh={forbidden ? undefined : () => list.refetch()} refreshing={list.isRefetching}>
      {online || forbidden ? null : (
        <Group>
          <Banner
            testID="service-charge-manage-offline"
            tone="warn"
            icon="cloud-off"
            title="Offline · months can't be changed"
            message="You can still read the months you have loaded."
          />
        </Group>
      )}
      {forbidden ? null : (
        <Group footer={REPLACE_SENTENCE}>
          <Button
            ref={addRef}
            testID="service-charge-add"
            label="Add a month"
            icon="plus"
            block
            disabled={!online || writes.busy}
            onPress={() => {
              opener.current = addRef.current;
              setForm({ month: null, opener });
            }}
          />
        </Group>
      )}
      {body}
      {form ? (
        <MonthFormSheet
          visible
          month={form.month}
          startMonth={startMonth}
          known={known}
          currency={currency}
          busy={writes.busy}
          writes={writes}
          onClose={() => setForm(null)}
          opener={form.opener}
        />
      ) : null}
    </Screen>
  );
}
