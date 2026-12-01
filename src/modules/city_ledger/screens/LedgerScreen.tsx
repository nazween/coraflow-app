import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';

import { currentPeriodMonth, isCurrentPeriod, PeriodStepper, useDebouncedCallback } from '@/features/opskit';
import { formatTime } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  ActionSheet,
  Banner,
  Button,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  NavBar,
  Screen,
  Section,
  Segmented,
  Text,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { ChargesList, ChargesSkeleton } from '../components/ChargesList';
import { AllStaffPane } from '../components/AllStaffPane';
import { FadeInView } from '../components/FadeInView';
import { HeroCard, type HeroData } from '../components/HeroCard';
import { LimitSheet } from '../components/LimitSheet';
import {
  ADMIN_OPENS_ON,
  NO_CHARGES_MESSAGE,
  NO_CHARGES_TITLE,
  OFFLINE_MESSAGE,
  PERIOD_FOOTER,
  offlineTitle,
} from '../copy';
import {
  ACCESS_CAP,
  ADMIN_CAP,
  adminHeaderOf,
  isForbiddenError,
  ledgerHeaderOf,
  useAdminLedger,
  useAdminLedgerAsShown,
  useCurrentLedger,
  useGo,
  useGoBack,
  useLedger,
  useLedgerAsShown,
} from '../hooks';
import { periodCountLine, periodWords } from '../ledgerMath';
import type { CurrentLedger, ExportFormat, StaffSpend } from '../types';
import { useLedgerExport } from '../useLedgerExport';
import { usePeriodSwap } from '../usePeriodSwap';

export type LedgerPane = 'mine' | 'all';

export interface LedgerScreenProps {
  /** Where a ledger administrator lands: "all" (the default, `ADMIN_OPENS_ON`) or "mine". A person without the capability always gets Mine. */
  initialPane?: LedgerPane;
  /** The route is `/m/city_ledger/admin`: it opens the All staff pane, and without `city_ledger.admin` it says so. */
  adminRoute?: boolean;
  /** The clock in epoch milliseconds, for the running period and "days left" (tests pass one). Default: the clock at the first render. */
  now?: number;
  /**
   * How long the pane takes to leave on a step to another period, before the period on screen changes. Default: 160 ms
   * (ADDITIONS.md 6.5). Tests pass a longer one to look at the screen in the middle of a swap.
   */
  swapOutMs?: number;
}

/** What the error card is told when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

/**
 * City ledger (CL-01 to CL-07, mockup screen 12): the person's own ledger of a period (Mine), and for a ledger administrator a
 * Mine / All staff switch. Both panes step through the 21st-to-20th periods with the kit's stepper. Mine is the hero card (the
 * amount, the gauge against the person's own limit, the split) and the charges by day; All staff is the total, the search and one row
 * per person. The nav bar's trailing button is Limit on Mine and Export (Excel or CSV, from an action sheet) on All staff; both are
 * off while the phone has no connection, and the last numbers stay on screen with "Offline. Ledger as of 09:38".
 *
 * Motion (ADDITIONS.md 6.5): a step to another period fades and slides the pane out, changes it, and slides it back in; the Mine /
 * All staff switch fades the new pane in. The period asked for is read from the first press and shown when the pane swaps, and the
 * views are keyed on the pane alone, so the search field keeps its focus.
 */
export function LedgerScreen({ initialPane, adminRoute = false, now, swapOutMs }: LedgerScreenProps) {
  const { space } = useTheme();
  const go = useGo();
  const goBack = useGoBack();
  const online = useIsOnline();
  const canAccess = useCan(ACCESS_CAP);
  const canAdmin = useCan(ADMIN_CAP);
  const [startedAt] = useState(() => Date.now());
  const nowMs = now ?? startedAt;

  const defaultPane: LedgerPane = adminRoute ? 'all' : (initialPane ?? ADMIN_OPENS_ON);
  const [chosen, setChosen] = useState<LedgerPane | null>(null);
  const pane: LedgerPane = canAdmin ? (chosen ?? defaultPane) : 'mine';

  // The running period is the last one the arrows reach. The period on screen (`month`) changes when the pane swaps.
  const running = currentPeriodMonth(nowMs);
  const swap = usePeriodSwap(running, { max: running, outMs: swapOutMs });
  const month = swap.month;
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const applySearch = useDebouncedCallback((value: string) => setSearch(value.trim()), 300);
  const onChangeText = (value: string) => {
    setText(value);
    applySearch(value);
  };

  const [limitOpen, setLimitOpen] = useState(false);
  // Where screen reader focus goes when the limit sheet closes: the button that opened it. Each of the three has its own view,
  // so each can hold the ref the sheet is given (the two in the nav bar are this screen's own elements for that reason).
  const navLimitRef = useRef<View>(null);
  const inlineLimitRef = useRef<View>(null);
  const [limitOpener, setLimitOpener] = useState<React.RefObject<View | null> | undefined>(undefined);
  const openLimit = (opener: React.RefObject<View | null>) => {
    setLimitOpener(opener);
    setLimitOpen(true);
  };
  const [exportOpen, setExportOpen] = useState(false);
  const navExportRef = useRef<View>(null);
  const exporter = useLedgerExport();

  // Nothing is asked of the server for a person who may not open the screen (no access, or the administrators' route without the capability).
  const blocked = !canAccess || (adminRoute && !canAdmin);
  const mineOn = !blocked && pane === 'mine';
  const allOn = !blocked && canAdmin && pane === 'all';
  // The period asked for (`swap.coming`) is read from the first press, so it is on the phone when the pane swaps to it. Until then the
  // period still on screen is what is drawn, from what is already in memory.
  const isRunning = isCurrentPeriod(month, nowMs);
  const askedLedger = useLedger(swap.coming, mineOn);
  const shownLedger = useLedgerAsShown(month);
  const ledger = swap.leaving ? shownLedger : askedLedger;
  const comingIsRunning = swap.coming !== month && isCurrentPeriod(swap.coming, nowMs);
  const current = useCurrentLedger(mineOn && (isRunning || comingIsRunning));
  const askedAdmin = useAdminLedger(swap.coming, search, allOn);
  const shownAdmin = useAdminLedgerAsShown(month, search);
  const admin = swap.leaving ? shownAdmin : askedAdmin;

  const header = ledgerHeaderOf(ledger.data);
  const adminHeader = adminHeaderOf(admin.data);

  const refresh = useCallback(async () => {
    let waiting: Promise<unknown> | undefined;
    requireOnline(
      () => {
        waiting = pane === 'mine'
          ? Promise.all([askedLedger.refetch(), isRunning || comingIsRunning ? current.refetch() : undefined])
          : askedAdmin.refetch();
      },
      { toast },
    );
    await waiting?.catch(() => undefined);
  }, [pane, askedLedger, current, askedAdmin, isRunning, comingIsRunning]);

  const forbidden = blocked || (pane === 'all' && isForbiddenError(admin.error)) || (pane === 'mine' && isForbiddenError(ledger.error));

  // --- the nav bar ---------------------------------------------------------------------------------------------------------

  const trailing: React.ReactNode = forbidden
    ? undefined
    : pane === 'mine'
      ? (
          // The sheet starts from the limit as the ledger says it, so it waits for the first answer.
          <GlassButton
            ref={navLimitRef}
            testID="ledger-nav-limit"
            label="Limit"
            disabled={!online || header === undefined}
            onPress={() => openLimit(navLimitRef)}
          />
        )
      : (
          <GlassButton
            ref={navExportRef}
            testID="ledger-nav-export"
            icon="share"
            accessibilityLabel="Export"
            disabled={!online || exporter.busy || adminHeader === undefined}
            onPress={() => setExportOpen(true)}
          />
        );

  const navBar = (
    <NavBar
      testID="ledger-nav"
      title="City ledger"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
      trailing={trailing}
    />
  );

  if (forbidden) {
    return (
      <Screen testID="ledger-screen" navBar={navBar} contentContainerStyle={{ paddingHorizontal: space.gutter }}>
        <ForbiddenState testID="ledger-forbidden" action={{ label: 'Go back', onPress: goBack }} />
      </Screen>
    );
  }

  const openStaff = (row: StaffSpend) => go(`/m/city_ledger/admin/${encodeURIComponent(row.staffId)}?month=${month}`);

  const showOffline = !online && (pane === 'mine' ? header !== undefined || current.data !== undefined : adminHeader !== undefined);
  const updatedAt = pane === 'mine' ? ledger.dataUpdatedAt : admin.dataUpdatedAt;
  const asOf = updatedAt > 0 ? formatTime(updatedAt) : '';

  const exportMessage =
    adminHeader && search === ''
      ? `Export ${periodWords(month)} for ${adminHeader.staffCount} staff`
      : `Export ${periodWords(month)}`;
  const startExport = (format: ExportFormat) => {
    setExportOpen(false);
    exporter.run(month, format);
  };

  return (
    <Screen
      testID="ledger-screen"
      navBar={navBar}
      onRefresh={refresh}
      contentContainerStyle={{ paddingHorizontal: space.gutter, gap: space.md }}
    >
      {showOffline ? (
        <Banner
          testID="ledger-offline"
          tone="warn"
          icon="cloud-off"
          title={offlineTitle(asOf)}
          message={OFFLINE_MESSAGE}
          onPress={() => void refresh()}
          accessibilityHint="Tries to reconnect"
        />
      ) : null}

      {canAdmin ? (
        <Segmented
          testID="ledger-pane"
          accessibilityLabel="Show"
          options={[
            { value: 'mine', label: 'Mine' },
            { value: 'all', label: 'All staff' },
          ]}
          value={pane}
          onChange={(next) => setChosen(next as LedgerPane)}
        />
      ) : null}

      <PeriodStepper value={month} onChange={swap.to} now={nowMs} style={{ marginVertical: space.xs }} />

      {/* Two views, one job each. The outer one fades a pane in after the Mine / All staff switch, and keeps the old period from being
          pressed while it leaves; the inner one is what a step to another period slides and fades. The outer view is keyed on the pane
          alone, so a step keeps both (and the search field inside) mounted. */}
      <FadeInView key={pane} testID="ledger-pane-arrive" pointerEvents={swap.leaving ? 'none' : 'auto'}>
        <Animated.View testID="ledger-pane-swap" style={[swap.paneStyle]}>
          {pane === 'mine' ? (
            <MinePane
              month={month}
              now={nowMs}
              ledger={ledger}
              current={current.data?.data}
              running={isRunning}
              online={online}
              onSetLimit={() => openLimit(inlineLimitRef)}
              limitRef={inlineLimitRef}
            />
          ) : (
            <AllStaffPane
              month={month}
              query={admin}
              text={text}
              onChangeText={onChangeText}
              search={search}
              onOpenStaff={openStaff}
              now={nowMs}
            />
          )}
        </Animated.View>
      </FadeInView>

      <LimitSheet
        visible={limitOpen}
        onClose={() => setLimitOpen(false)}
        current={header?.limit ?? { enabled: false, limit: 0 }}
        opener={limitOpener}
      />
      <ActionSheet
        visible={exportOpen}
        onClose={() => setExportOpen(false)}
        message={exportMessage}
        opener={navExportRef}
        actions={[
          { label: 'Excel (.xlsx)', onPress: () => startExport('xlsx') },
          { label: 'CSV', onPress: () => startExport('csv') },
        ]}
      />
    </Screen>
  );
}

interface MinePaneProps {
  month: string;
  now: number;
  ledger: ReturnType<typeof useLedger>;
  current: CurrentLedger | undefined;
  running: boolean;
  online: boolean;
  onSetLimit: () => void;
  limitRef: React.Ref<View>;
}

function MinePane({ month, now, ledger, current, running, online, onSetLimit, limitRef }: MinePaneProps) {
  const { space } = useTheme();
  const header = ledgerHeaderOf(ledger.data);
  const items = ledger.data?.items ?? [];
  const total = ledger.data?.pages[0]?.meta.total ?? items.length;

  // The first paint of the hero amount: the running period's total from GET /city-ledger/current, while the full ledger loads.
  const firstPaint: HeroData | undefined =
    running && current && current.hasData && current.month === month ? { total: current.total, limit: current.limit } : undefined;
  const hero: HeroData | undefined = header
    ? {
        total: header.total,
        limit: header.limit,
        freedomShopTotal: header.freedomShopTotal,
        otherOutletsTotal: header.otherOutletsTotal,
        lastSyncedAt: header.lastSyncedAt,
      }
    : firstPaint;

  const failed = header === undefined && ledger.isError;
  const waiting = header === undefined && !ledger.isError && ledger.fetchStatus === 'paused';

  if ((failed || waiting) && !hero) {
    return (
      <ErrorState
        testID="ledger-error"
        title="Couldn't load your ledger"
        error={failed ? (ledger.error as ErrorLike) : OFFLINE}
        onRetry={() => void ledger.refetch()}
        retrying={ledger.isRefetching}
      />
    );
  }

  let charges: React.ReactNode;
  if (failed || waiting) {
    charges = (
      <ErrorState
        testID="ledger-charges-error"
        title="Couldn't load your charges"
        error={failed ? (ledger.error as ErrorLike) : OFFLINE}
        onRetry={() => void ledger.refetch()}
        retrying={ledger.isRefetching}
      />
    );
  } else if (header === undefined) {
    charges = <ChargesSkeleton />;
  } else if (items.length === 0) {
    charges = <EmptyState testID="ledger-empty" icon="book" tone="fill" title={NO_CHARGES_TITLE} message={NO_CHARGES_MESSAGE} />;
  } else {
    charges = (
      <View style={{ gap: space.md }}>
        <ChargesList transactions={items} now={now} />
        {ledger.isFetchNextPageError ? (
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }} testID="ledger-more-error">
            Couldn&apos;t load more charges.
          </Text>
        ) : null}
        {ledger.hasNextPage ? (
          <Button
            testID="ledger-more"
            variant="secondary"
            label={ledger.isFetchNextPageError ? 'Try again' : 'Load more'}
            accessibilityHint="Shows the next charges"
            loading={ledger.isFetchingNextPage}
            loadingLabel="Loading"
            onPress={() => void ledger.fetchNextPage()}
            block
          />
        ) : null}
      </View>
    );
  }

  return (
    <View testID="ledger-mine-pane" style={{ gap: space.md }}>
      <HeroCard
        data={hero}
        month={month}
        now={now}
        onSetLimit={onSetLimit}
        limitDisabled={!online || header === undefined}
        limitRef={limitRef}
      />
      <Section title="Charges" aside={header !== undefined && !failed ? periodCountLine(total) : undefined} testID="ledger-charges-section">
        {charges}
      </Section>
      {header !== undefined ? (
        <Text role="caption" tone="muted" testID="ledger-footer" style={{ marginHorizontal: space.xs }}>
          {PERIOD_FOOTER}
        </Text>
      ) : null}
    </View>
  );
}
