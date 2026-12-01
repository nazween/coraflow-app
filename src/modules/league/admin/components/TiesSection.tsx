import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Group, Pill, Section, Text, confirm, useTheme, type SheetProps } from '@/ui';

import { TeamBadge, type LeagueTie } from '../../shared';
import { resolveTie } from '../api';
import { currentTieOrder, moveItem, tieKey } from '../order';
import type { AdminView } from './AdminFrame';
import { ReorderList } from './ReorderList';
import type { OverrideJob } from './useOverrideFlow';

export interface TiesSectionProps {
  view: AdminView;
  write: (job: OverrideJob) => void;
  busy: boolean;
}

/** "Places 2–3". */
function placesText(tie: LeagueTie): string {
  return tie.from === tie.to ? `Place ${tie.from}` : `Places ${tie.from}–${tie.to}`;
}

/**
 * Resolve a tie (NL-10): teams that are level after every tie-breaker (`state.raw_ties`, which editors get). For each tie the
 * person puts the teams in the order they approve with the up and down buttons, then "Approve this order" asks once and
 * sends `POST /league/ties` with the team ids, best first. The approved order only applies while the teams stay exactly
 * level. A tie that decides who qualifies is marked in words as well as a colour.
 */
export function TiesSection({ view, write, busy }: TiesSectionProps) {
  const { state, teams, headers, online } = view;
  const { space } = useTheme();
  const [drafts, setDrafts] = useState<Record<string, number[]>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const nameOf = (id: number) => {
    const team = teams.get(id);
    return team ? team.name || `Team ${team.code}` : `Team ${id}`;
  };

  /** `opener` is the tie's "Approve this order" button: focus comes back to it when the confirm or the reason sheet closes. */
  const approve = async (tie: LeagueTie, order: number[], opener: SheetProps['opener']) => {
    const key = tieKey(tie);
    const agreed = await confirm({
      title: 'Approve this order?',
      message: order.map((id, index) => `${tie.from + index}. ${nameOf(id)}`).join('   '),
      confirmLabel: 'Approve order',
      opener,
    });
    if (!agreed) return;
    write({
      send: async (reason) => {
        setSaving(key);
        try {
          return await resolveTie(order, reason);
        } finally {
          setSaving(null);
        }
      },
      fallback: 'Tie order approved',
      overrideLabel: 'Override and save',
      opener,
      onDone: () =>
        setDrafts((current) => {
          const { [key]: _done, ...rest } = current;
          return rest;
        }),
    });
  };

  return (
    <Group footer="These teams are level after every tie-breaker. Set the order you approve; it applies only while they stay exactly level.">
      <Section title="Resolve a tie" variant="small">
        {state.raw_ties.length === 0 ? (
          <Card padded testID="league-ties-none">
            <Text role="callout" tone="muted">
              No teams are level right now.
            </Text>
          </Card>
        ) : (
          <View style={{ gap: space.xl }}>
            {state.raw_ties.map((tie) => {
              const key = tieKey(tie);
              const order = drafts[key] ?? currentTieOrder(tie.team_ids, state.standings);
              return (
                <View key={key} testID={`league-tie-${key}`} style={{ gap: space.md }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, marginHorizontal: space.xs }}>
                    <Text role="subhead" tone="lagoon">
                      {placesText(tie)} · {order.length} teams
                    </Text>
                    {tie.affects_qualification ? <Pill label="Decides qualification" icon="alert" tone="coral" testID={`league-tie-${key}-flag`} /> : null}
                  </View>
                  <ReorderList
                    testID={`league-tie-${key}-list`}
                    items={order.map((id) => ({
                      key: String(id),
                      label: nameOf(id),
                      leading: <TeamBadge team={teams.get(id) ?? null} size={30} headers={headers} />,
                    }))}
                    firstPlace={tie.from}
                    disabled={!online || busy}
                    onMove={(index, direction) => setDrafts((current) => ({ ...current, [key]: moveItem(order, index, direction) }))}
                  />
                  <ApproveButton
                    testID={`league-tie-${key}-approve`}
                    loading={saving === key}
                    disabled={!online || busy}
                    onPress={(opener) => void approve(tie, order, opener)}
                  />
                </View>
              );
            })}
          </View>
        )}
      </Section>
    </Group>
  );
}

/** "Approve this order" for one tie. It hands its own ref to the press, so focus can come back to this button. */
function ApproveButton({
  testID,
  loading,
  disabled,
  onPress,
}: {
  testID: string;
  loading: boolean;
  disabled: boolean;
  onPress: (opener: SheetProps['opener']) => void;
}) {
  const button = useRef<View>(null);
  return (
    <Button
      ref={button}
      testID={testID}
      label="Approve this order"
      loading={loading}
      loadingLabel="Saving…"
      disabled={disabled}
      block
      onPress={() => onPress(button)}
    />
  );
}
