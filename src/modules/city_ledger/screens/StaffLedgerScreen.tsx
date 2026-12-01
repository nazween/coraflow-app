import React, { useCallback, useState } from 'react';
import { View } from 'react-native';

import { currentPeriodMonth, isCurrentPeriod, isMonthKey, PeriodStepper } from '@/features/opskit';
import { formatTime, money } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  CountUp,
  EmptyState,
  ErrorState,
  ForbiddenState,
  NavBar,
  Screen,
  Section,
  Skeleton,
  Text,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { AmountEditSheet } from '../components/AmountEditSheet';
import { ChargesList, ChargesSkeleton } from '../components/ChargesList';
import { NO_CHARGES_TITLE, OFFLINE_MESSAGE, offlineTitle } from '../copy';
import { ADMIN_CAP, isForbiddenError, useGoBack, useStaffLedger } from '../hooks';
import { chargeCount, periodWords } from '../ledgerMath';
import { STAFF_CODE } from '../schemas';
import type { LedgerTransaction } from '../types';

/** Back goes to the All staff list when nothing is under this screen (a link or a push opened it). */
const ADMIN_ROUTE = '/m/city_ledger/admin';

export interface StaffLedgerScreenProps {
  /** The staff code from the route. */
  staffId: string;
  /** The period the list was showing, "YYYY-MM"; the running period when missing or not a month. */
  month?: string | null;
  /** The clock in epoch milliseconds (tests pass one). */
  now?: number;
}

const OFFLINE: ErrorLike = { code: 'network' };
const formatTotal = (value: number) => money(value);

/**
 * One person's charges of a period (CL-06, CL-07), for a ledger administrator: the total and the number of charges, then every
 * stored charge by day, oldest first. A charge opens an edit sheet for its amount (online only, asks first); the total and the charge
 * are updated from the server's answer. The period is stepped with the same stepper as the list. Without `city_ledger.admin` the screen
 * is the forbidden state and asks the server for nothing.
 */
export function StaffLedgerScreen({ staffId, month: monthParam, now }: StaffLedgerScreenProps) {
  const { space } = useTheme();
  const goBack = useGoBack(ADMIN_ROUTE);
  const online = useIsOnline();
  const canAdmin = useCan(ADMIN_CAP);
  const [startedAt] = useState(() => Date.now());
  const nowMs = now ?? startedAt;

  const code = staffId.trim();
  const valid = STAFF_CODE.test(code);
  const [month, setMonth] = useState(() => (isMonthKey(monthParam) ? monthParam : currentPeriodMonth(nowMs)));
  const query = useStaffLedger(code, month, canAdmin && valid);

  const [editing, setEditing] = useState<LedgerTransaction | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  // The charge row that opened the edit: screen reader focus goes back to it when the sheet closes.
  const [editOpener, setEditOpener] = useState<React.RefObject<View | null> | undefined>(undefined);

  const page = query.data?.data;
  const forbidden = !canAdmin || isForbiddenError(query.error);
  const name = page?.staff?.name ?? null;
  const shownCode = (page?.staff?.staffId ?? code).toUpperCase();
  const title = name ?? shownCode;
  const subtitle = [name ? shownCode : null, page?.staff?.department].filter(Boolean).join(' · ') || undefined;

  const refresh = useCallback(async () => {
    let waiting: Promise<unknown> | undefined;
    requireOnline(
      () => {
        waiting = query.refetch();
      },
      { toast },
    );
    await waiting?.catch(() => undefined);
  }, [query]);

  const openEdit = (transaction: LedgerTransaction, opener: React.RefObject<View | null>) =>
    requireOnline(
      () => {
        setEditing(transaction);
        setEditOpener(opener);
        setEditOpen(true);
      },
      { toast },
    );

  const navBar = (
    <NavBar
      testID="staff-ledger-nav"
      title={forbidden || !valid ? 'City ledger' : title}
      largeTitle
      subtitle={forbidden || !valid ? undefined : subtitle}
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );

  if (forbidden) {
    return (
      <Screen testID="staff-ledger-screen" navBar={navBar} contentContainerStyle={{ paddingHorizontal: space.gutter }}>
        <ForbiddenState testID="staff-ledger-forbidden" action={{ label: 'Go back', onPress: goBack }} />
      </Screen>
    );
  }
  if (!valid) {
    return (
      <Screen testID="staff-ledger-screen" navBar={navBar} contentContainerStyle={{ paddingHorizontal: space.gutter }}>
        <EmptyState
          testID="staff-ledger-not-found"
          icon="search"
          tone="fill"
          title="We can't find that person"
          message="Open a person from the All staff list."
          action={{ label: 'Go back', onPress: goBack }}
        />
      </Screen>
    );
  }

  const failed = page === undefined && query.isError;
  const waiting = page === undefined && !query.isError && query.fetchStatus === 'paused';
  const asOf = query.dataUpdatedAt > 0 ? formatTime(query.dataUpdatedAt) : '';

  let body: React.ReactNode;
  if (failed || waiting) {
    body = (
      <ErrorState
        testID="staff-ledger-error"
        title="Couldn't load their charges"
        error={failed ? (query.error as ErrorLike) : OFFLINE}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (page === undefined) {
    body = (
      <>
        <Card padded testID="staff-ledger-summary-skeleton">
          <Skeleton width={190} height={40} />
          <View style={{ marginTop: 10 }}>
            <Skeleton width={120} height={14} />
          </View>
        </Card>
        <ChargesSkeleton />
      </>
    );
  } else {
    body = (
      <>
        <Card padded testID="staff-ledger-summary">
          <Text role="caption" tone="muted">
            {isCurrentPeriod(month, nowMs) ? 'Total this period' : `Total, ${periodWords(month)}`}
          </Text>
          <CountUp
            testID="staff-ledger-total"
            role="numeralL"
            value={page.totalAmount}
            format={formatTotal}
            style={{ marginTop: 6, marginBottom: 10 }}
          />
          <Text role="subhead" tone="muted" testID="staff-ledger-count">
            {chargeCount(page.transactions.length)}
          </Text>
        </Card>
        {page.transactions.length === 0 ? (
          <EmptyState
            testID="staff-ledger-empty"
            icon="book"
            tone="fill"
            title={NO_CHARGES_TITLE}
            message="They have no charges between the 21st and the 20th."
          />
        ) : (
          <Section title="Charges">
            <ChargesList transactions={page.transactions} now={nowMs} onPressCharge={openEdit} testID="staff-ledger-charges" />
            <Text role="caption" tone="muted" style={{ marginTop: space.md, marginHorizontal: space.xs }}>
              Tap a charge to change its amount. Only the amount changes.
            </Text>
          </Section>
        )}
      </>
    );
  }

  return (
    <Screen
      testID="staff-ledger-screen"
      navBar={navBar}
      onRefresh={refresh}
      contentContainerStyle={{ paddingHorizontal: space.gutter, gap: space.md }}
    >
      {!online && page !== undefined ? (
        <Banner
          testID="staff-ledger-offline"
          tone="warn"
          icon="cloud-off"
          title={offlineTitle(asOf)}
          message={OFFLINE_MESSAGE}
          onPress={() => void refresh()}
          accessibilityHint="Tries to reconnect"
        />
      ) : null}
      <PeriodStepper value={month} onChange={setMonth} now={nowMs} style={{ marginVertical: space.xs }} />
      {body}
      <AmountEditSheet
        visible={editOpen}
        onClose={() => setEditOpen(false)}
        transaction={editing}
        staffId={code}
        staffName={name ?? shownCode}
        month={month}
        opener={editOpener}
      />
    </Screen>
  );
}
