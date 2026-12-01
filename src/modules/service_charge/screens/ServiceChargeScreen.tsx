import React from 'react';

import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';

import { HeroCard, HeroSkeleton } from '../components/HeroCard';
import { MonthRow } from '../components/MonthRow';
import { heroOf } from '../format';
import { useCanManage, useCanRead, useCurrentCharge, useServiceCharge } from '../hooks';
import { leave, openManage } from '../navigation';
import type { ServiceCharge } from '../schemas';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  Screen,
  Section,
  SkeletonRow,
  useTheme,
  type ErrorLike,
} from '@/ui';

/** What the screen says when nothing has been published. */
export const NOTHING_PUBLISHED = 'No service charge has been published yet';

/** A failure that never reached the server, for the state shown when the phone starts offline. */
const NO_CONNECTION: ErrorLike = { code: 'network', status: 0 };

/**
 * Service charge (SC-01, SC-02): the monthly amount every staff member looks for.
 *
 * The latest amount is the one bold element of the screen: a card with the month as the eyebrow and the amount as a 52 pt numeral that
 * counts up. Under it the last six months as rows. A person who may record the months has Manage in the bar.
 *
 * Two reads paint the screen. `GET /service-charge` is the truth: the months, the latest one and the manage rule. `GET /service-charge/current`
 * is small and lands first: it paints the hero while the list is on its way (the same answer that paints the Home card). A change
 * notice, and every opening of the screen, read both again.
 *
 * States: a skeleton with the footprint of the card and the rows; the empty state when nothing is published; the error state with Try
 * again; offline, the amounts that were loaded stay and a banner says so; forbidden when the server refuses the read.
 */
export function ServiceChargeScreen() {
  const access = useCanRead();
  const canManage = useCanManage();
  const online = useIsOnline();
  const list = useServiceCharge(access);
  const current = useCurrentCharge(access);

  const refused = (error: unknown) => isApiError(error) && error.isForbidden();
  const forbidden = !access || refused(list.error) || refused(current.error);

  const summary = list.data;
  const hero = heroOf(summary, current.data);
  const reread = () => Promise.all([list.refetch(), current.refetch()]);

  const navBar = (
    <NavBar
      testID="service-charge-nav"
      title="Service charge"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
      trailing={
        canManage && !forbidden ? (
          <GlassButton testID="service-charge-manage" label="Manage" accessibilityLabel="Manage service charge" onPress={openManage} />
        ) : undefined
      }
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState testID="service-charge-forbidden" action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (hero === undefined) {
    // Nothing can be painted yet: the list has not answered (or failed with nothing cached) and the first paint did not name a month.
    body = list.isError ? (
      <Group>
        <ErrorState
          testID="service-charge-error"
          title="Couldn't load the service charge"
          error={list.error as ErrorLike}
          onRetry={() => void reread()}
          retrying={list.isFetching}
        />
      </Group>
    ) : list.fetchStatus === 'paused' ? (
      <Group>
        <ErrorState testID="service-charge-offline-empty" title="Couldn't load the service charge" error={NO_CONNECTION} onRetry={() => void reread()} />
      </Group>
    ) : (
      <Group testID="service-charge-loading" accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
        <HeroSkeleton />
      </Group>
    );
  } else if (hero === null) {
    body = (
      <Group>
        <EmptyState
          testID="service-charge-empty"
          icon="coins"
          tone="fill"
          title={NOTHING_PUBLISHED}
          message={canManage ? 'Add the first month under Manage.' : 'As soon as a manager adds a month, its amount shows here.'}
          action={canManage ? { label: 'Go to Manage', onPress: openManage } : undefined}
        />
      </Group>
    );
  } else {
    body = (
      <>
        <Group>
          <HeroCard month={hero} />
        </Group>
        <Months summary={summary} error={list.error} loading={list.isFetching} onRetry={() => void list.refetch()} />
      </>
    );
  }

  return (
    <Screen testID="service-charge-screen" navBar={navBar} onRefresh={forbidden ? undefined : reread} refreshing={list.isRefetching || current.isRefetching}>
      {!online && !forbidden ? (
        <Group>
          <Banner
            testID="service-charge-offline"
            tone="warn"
            icon="cloud-off"
            title="Offline · months can't be changed"
            message="You can still read the amounts you have loaded."
          />
        </Group>
      ) : null}
      {body}
    </Screen>
  );
}

interface MonthsProps {
  /** The list answer, or undefined while it has not arrived. */
  summary: ServiceCharge | undefined;
  /** Why the list has no answer, when the read failed. */
  error: unknown;
  loading: boolean;
  onRetry: () => void;
}

/** The last six months as rows. Until the list answers: its skeleton; if the read failed: Try again under the hero that the first paint painted. */
function Months({ summary, error, loading, onRetry }: MonthsProps) {
  const { space } = useTheme();
  if (!summary) {
    if (error !== null) {
      return (
        <Group>
          <ErrorState testID="service-charge-months-error" title="Couldn't load the months" error={error as ErrorLike} onRetry={onRetry} retrying={loading} />
        </Group>
      );
    }
    return (
      <Group testID="service-charge-months-loading" accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ marginBottom: space.md }}>
        <SkeletonRow count={6} lines={2} leading="none" card />
      </Group>
    );
  }
  if (summary.months.length === 0) return null;
  const currentId = summary.current_month?.id;
  return (
    <Group>
      <Section title="Recent months" />
      <Card testID="service-charge-months">
        {summary.months.map((month) => (
          <MonthRow key={month.id} month={month} isCurrent={month.id === currentId} />
        ))}
      </Card>
    </Group>
  );
}
