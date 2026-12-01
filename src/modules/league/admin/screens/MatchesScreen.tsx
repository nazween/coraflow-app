import React, { useMemo, useRef, useState } from 'react';

import { Card, EmptyState, Group, Section, type SheetProps } from '@/ui';

import { groupByDay, type LeagueMatch } from '../../shared';
import { AdminFrame, type AdminView } from '../components/AdminFrame';
import { MatchEditor } from '../components/MatchEditor';
import { MatchRow } from '../components/MatchRow';
import { ADMIN_ROUTES, useReloadLeague } from '../hooks';

/** The match that was pressed, and the row to return screen reader focus to when its sheet closes. */
interface Opened {
  match: LeagueMatch;
  opener: SheetProps['opener'];
  /** Counts the openings, so the editor starts again from the match each time (it keeps its own form). */
  n: number;
}

/**
 * `/m/league/admin/matches` (NL-05): every match, grouped by day, the knockout games last. Pressing one opens the match
 * editor in a large sheet. Needs a connection to save; offline the rows are dimmed and the offline note says why.
 */
export function MatchesScreen() {
  return (
    <AdminFrame testID="league-admin-matches" title="Matches" backTo={ADMIN_ROUTES.menu}>
      {(view) => <MatchesBody view={view} />}
    </AdminFrame>
  );
}

function MatchesBody({ view }: { view: AdminView }) {
  const { state, teams, headers, online } = view;
  const reload = useReloadLeague();
  const [opened, setOpened] = useState<Opened | null>(null);
  const openings = useRef(0);

  const groups = useMemo(() => groupByDay(state.matches), [state.matches]);

  // The editor is given the match as the league holds it now, so a result that arrives while it is open does not move under it.
  const open = (match: LeagueMatch, opener: SheetProps['opener']) => {
    openings.current += 1;
    setOpened({ match, opener, n: openings.current });
  };

  if (state.matches.length === 0) {
    return (
      <Group>
        <EmptyState
          testID="league-admin-matches-empty"
          icon="trophy"
          tone="fill"
          title="No matches yet"
          message="The fixtures appear here once the league has drawn them."
        />
      </Group>
    );
  }

  return (
    <>
      {groups.map((group) => (
        <Group key={group.key} testID={`league-admin-day-${group.key}`}>
          <Section title={group.heading} variant="small">
            <Card>
              {group.matches.map((match) => (
                <MatchRow key={match.id} match={match} teams={teams} headers={headers} disabled={!online} onPress={open} />
              ))}
            </Card>
          </Section>
        </Group>
      ))}

      {opened ? (
        <MatchEditor
          key={`${opened.match.id}-${opened.n}`}
          match={opened.match}
          teams={teams}
          headers={headers}
          opener={opened.opener}
          reload={reload}
          // Closes this opening only: a late answer of an earlier editor never closes one opened after it.
          onClose={() => setOpened((current) => (current?.n === opened.n ? null : current))}
        />
      ) : null}
    </>
  );
}
