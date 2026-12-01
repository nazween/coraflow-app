import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatDate } from '@/lib/format';
import { useIsOnline } from '@/lib/net';
import { Banner, Card, CountUp, EmptyState, ErrorState, ForbiddenState, NavBar, Row, Screen, Section, Skeleton, SkeletonRow, Text, useTheme } from '@/ui';

import { useCurrent, useMine } from '../hooks';
import { useGoBack } from '../navigation';
import { countMentions, type HistoryRow, type MineAnswer, type MonthTotal } from '../schemas';
import { isForbidden } from '../useSaveBatch';

const COULD_NOT_LOAD = "Couldn't load your mentions";

/** The months the person was mentioned in, newest first, with their totals. */
function Months({ months }: { months: readonly MonthTotal[] }) {
  const { space } = useTheme();
  return (
    <View style={{ marginHorizontal: space.gutter }} testID="ta-mine-months">
      <Section title="Monthly summary" aside="Mentions" />
      <Card>
        {months.map((month) => (
          <Row
            key={month.month}
            testID={`ta-mine-month-${month.month}`}
            title={month.month_label}
            value={`${month.total_mentions}`}
            accessibilityLabel={`${month.month_label}: ${countMentions(month.total_mentions)}`}
          />
        ))}
      </Card>
    </View>
  );
}

/** Every time the person was mentioned, newest first: how many, in which period, who logged it, and the day. */
function History({ history }: { history: readonly HistoryRow[] }) {
  const { space } = useTheme();
  return (
    <View style={{ marginHorizontal: space.gutter }} testID="ta-mine-history">
      <Section title="History" aside={`${history.length} ${history.length === 1 ? 'time' : 'times'}`} />
      <Card>
        {history.map((row) => {
          const author = row.logged_by ? row.logged_by.name : 'Unknown';
          const day = formatDate(row.created_at, { year: 'auto' });
          return (
            <Row
              key={row.id}
              testID={`ta-mine-row-${row.id}`}
              icon="comment"
              iconTone="sky"
              title={countMentions(row.mention_count)}
              subtitle={`${row.period_label ?? row.month_label} · Logged by ${author}`}
              value={day}
              accessibilityLabel={`${countMentions(row.mention_count)}, ${row.period_label ?? row.month_label}, logged by ${author}, ${day}`}
            />
          );
        })}
      </Card>
    </View>
  );
}

/** The form of the screen while the first answer is on its way: the hero and the lists, where the real ones will be. */
function MineSkeleton() {
  const { space } = useTheme();
  return (
    <View testID="ta-mine-loading">
      <View style={{ marginHorizontal: space.gutter, marginBottom: space.xxl }}>
        <Card padded>
          <View style={{ gap: space.md }}>
            <Skeleton width={180} height={14} />
            <Skeleton width={96} height={56} />
            <Skeleton width="60%" height={16} />
          </View>
        </Card>
      </View>
      <View style={{ marginHorizontal: space.gutter }}>
        <SkeletonRow count={3} lines={1} card />
      </View>
    </View>
  );
}

/**
 * /m/ta_mentions/mine: the signed-in person's own mentions, for everybody who is signed in. The number of the running
 * period as a large numeral, then the totals by month and the history of every time they were mentioned.
 *
 * The numeral's first paint comes from `GET /ta-mentions/current`, a small answer made for it; the months and the history
 * follow from `GET /ta-mentions/mine`, whose running total is the one that stays (the two are the same number, read a
 * moment apart). A person with no mentions yet sees a kind word instead of two empty lists.
 */
export function MyMentionsScreen() {
  const { space } = useTheme();
  const goBack = useGoBack();
  const online = useIsOnline();
  const mine = useMine();
  const current = useCurrent();

  const frame = (children: ReactNode) => (
    <Screen
      testID="ta-mine-screen"
      navBar={<NavBar title="My mentions" largeTitle subtitle="The times guests named you in a review" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      onRefresh={() => Promise.all([mine.refetch(), current.refetch()])}
    >
      {children}
    </Screen>
  );
  /** A state card, in from the sides as every card is. */
  const carded = (children: ReactNode) => <View style={{ marginHorizontal: space.gutter }}>{children}</View>;
  const refresh = () => Promise.all([mine.refetch(), current.refetch()]);

  // The server's refusal is final, even over a copy that was saved on the phone.
  if (isForbidden(mine.error) || isForbidden(current.error)) return frame(carded(<ForbiddenState testID="ta-mine-forbidden" />));
  if (mine.data === undefined && current.data === undefined) {
    const failure = mine.error ?? current.error;
    if (failure) {
      return frame(
        carded(<ErrorState testID="ta-mine-error" title={COULD_NOT_LOAD} error={failure} onRetry={() => void refresh()} retrying={mine.isRefetching || current.isRefetching} />),
      );
    }
    // Offline with nothing saved: the queries wait for the connection, and a skeleton that never ends would say nothing.
    if (!online) return frame(carded(<ErrorState testID="ta-mine-offline" title={COULD_NOT_LOAD} error={{ code: 'network' }} onRetry={() => void refresh()} />));
    return frame(<MineSkeleton />);
  }

  const answer: MineAnswer | undefined = mine.data;
  const now = current.data;
  const total = answer ? answer.current_period_total : now && now.has_data ? now.total : 0;
  const periodName = answer?.current_period || now?.month_name || '';
  const periodLabel = answer?.period_label || now?.period_label || '';
  const period = [periodName ? `for ${periodName}` : '', periodLabel].filter((part) => part !== '').join(' · ');

  let body: ReactNode;
  if (answer) {
    const nothing = answer.monthly_summary.length === 0 && answer.history.length === 0;
    body = nothing ? (
      carded(
        <EmptyState
          testID="ta-mine-empty"
          icon="starbubble"
          tone="sand"
          title="No mentions yet"
          message="When a guest names you in a review and it is logged, it will show here."
        />,
      )
    ) : (
      <>
        {answer.monthly_summary.length > 0 ? <Months months={answer.monthly_summary} /> : null}
        {answer.history.length > 0 ? (
          <View style={{ marginTop: space.xxl }}>
            <History history={answer.history} />
          </View>
        ) : null}
      </>
    );
  } else if (mine.error) {
    body = carded(<ErrorState testID="ta-mine-lists-error" title={COULD_NOT_LOAD} error={mine.error} onRetry={() => void mine.refetch()} retrying={mine.isRefetching} />);
  } else if (!online) {
    // The total was saved; the lists need the server.
    body = carded(<Banner tone="warn" icon="cloud-off" title="Offline" message="Your months and history need a connection." testID="ta-mine-offline-note" />);
  } else {
    body = carded(<SkeletonRow count={3} lines={1} card />);
  }

  return frame(
    <View>
      {!online && answer ? (
        <View style={{ marginHorizontal: space.gutter, marginBottom: space.md }}>
          <Banner tone="warn" icon="cloud-off" title="Offline" message="You can still read what is saved." testID="ta-mine-offline-note" />
        </View>
      ) : null}
      <View style={{ marginHorizontal: space.gutter, marginBottom: space.xxl }}>
        <Card padded testID="ta-mine-hero" accessible accessibilityLabel={`${countMentions(total)} this period${period ? `, ${period}` : ''}`}>
          <Text role="caption" tone="muted" style={styles.overline}>
            Mentions this period
          </Text>
          <CountUp value={total} role="numeralXL" testID="ta-mine-total" />
          {period ? (
            <Text role="subhead" tone="muted">
              {period}
            </Text>
          ) : null}
        </Card>
      </View>
      {body}
    </View>,
  );
}

const styles = StyleSheet.create({
  overline: { textTransform: 'uppercase', letterSpacing: 0.65, marginBottom: 4 },
});
