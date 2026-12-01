import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { useApiQuery } from '@/lib/query';
import { Banner, Button, Card, EmptyState, ErrorState, Group, Section, SkeletonRow, confirm, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import { fetchAudit, revertAudit } from '../api';
import { AdminFrame, type AdminView } from '../components/AdminFrame';
import { AuditEntryCard } from '../components/AuditEntryCard';
import { useOverrideFlow } from '../components/useOverrideFlow';
import { revertQuestion } from '../format';
import { ADMIN_ROUTES, AUDIT_KEY } from '../hooks';
import type { AuditEntry } from '../schemas';

/** How many entries show at first, and how many more each "Show older changes" adds. The server sends up to 300. */
const PAGE = 40;

/**
 * `/m/league/admin/log` (NL-12, NL-13): the change log, newest first: who changed what and when, before and after, and the
 * reason. "Revert" is offered only on an entry the server says is revertible; it asks first, and then sends
 * `POST /league/audit/{id}/revert`. A revert can ask for a reason once the knockout has begun (`override_required`). The log
 * names the editors, so it is read each time the screen opens and is never written to disk.
 */
export function LogScreen() {
  const client = useQueryClient();
  // A pull reads the change log too: other editors' changes (and the website's) appear without leaving the screen.
  const refreshLog = () => client.refetchQueries({ queryKey: AUDIT_KEY, type: 'active' });
  return (
    <AdminFrame testID="league-admin-log" title="Change log" backTo={ADMIN_ROUTES.menu} alsoRefresh={refreshLog}>
      {(view) => <LogBody view={view} />}
    </AdminFrame>
  );
}

function LogBody({ view }: { view: AdminView }) {
  const { state, teams, online } = view;
  const { space } = useTheme();
  const flow = useOverrideFlow();
  const [shown, setShown] = useState(PAGE);

  const query = useApiQuery<AuditEntry[]>(AUDIT_KEY, async ({ signal }) => ({ data: await fetchAudit(signal) }), { persist: false });
  const entries = query.data?.data;
  const context = useMemo(() => ({ teams, countries: state.countries }), [teams, state.countries]);

  const revert = async (entry: AuditEntry, opener: SheetProps['opener']): Promise<void> => {
    const agreed = await confirm({
      title: 'Undo this change?',
      message: revertQuestion(entry),
      confirmLabel: 'Revert',
      opener,
    });
    if (!agreed) return;
    flow.write({
      send: (reason) => revertAudit(entry.id, reason),
      fallback: 'Change undone',
      overrideLabel: 'Override and undo',
      opener,
      // "Already undone" and "cannot be undone from here" mean the log on screen is out of date: read it again.
      onConflict: () => void query.refetch(),
    });
  };

  let body: React.ReactNode;
  if (entries === undefined && query.isError) {
    body = (
      <ErrorState
        testID="league-log-error"
        title="Couldn't load the change log"
        error={query.error as ErrorLike}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (entries === undefined && query.fetchStatus === 'paused') {
    body = (
      <ErrorState testID="league-log-offline-empty" title="Couldn't load the change log" error={{ code: 'network', status: 0 }} onRetry={() => void query.refetch()} retrying={false} />
    );
  } else if (entries === undefined) {
    body = <SkeletonRow testID="league-log-skeleton" count={4} leading="none" lines={2} card />;
  } else if (entries.length === 0) {
    body = (
      <EmptyState testID="league-log-empty" icon="history" tone="fill" title="No changes yet" message="Every change to the league is listed here, newest first." />
    );
  } else {
    body = (
      <View style={{ gap: space.md }}>
        <Card testID="league-log-list">
          {entries.slice(0, shown).map((entry) => (
            <AuditEntryCard key={entry.id} entry={entry} context={context} disabled={!online || flow.busy} onRevert={(item, opener) => void revert(item, opener)} />
          ))}
        </Card>
        {entries.length > shown ? (
          <Button testID="league-log-more" label="Show older changes" variant="secondary" size="sm" onPress={() => setShown((count) => count + PAGE)} />
        ) : null}
      </View>
    );
  }

  const refreshFailed = entries !== undefined && query.isError && online;

  return (
    <>
      {refreshFailed ? (
        <Group>
          <Banner
            testID="league-log-refresh-failed"
            tone="warn"
            title="Couldn't refresh the change log"
            message="You are seeing the last list read."
            action={{ label: 'Try again', onPress: () => void query.refetch() }}
          />
        </Group>
      ) : null}
      <Group footer={entries !== undefined && entries.length >= 300 ? 'Only the newest 300 changes are listed.' : undefined}>
        <Section title="Newest first" variant="small">
          {body}
        </Section>
      </Group>
      {flow.sheet}
    </>
  );
}
