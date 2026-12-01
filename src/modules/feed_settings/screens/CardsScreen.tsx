import React from 'react';

import { useIsOnline } from '@/lib/net';
import { Card, Group } from '@/ui';

import { putCards } from '../api';
import { AccessGate, Frame } from '../components/Frame';
import { QueryBody } from '../components/QueryBody';
import { AutoSaveSwitchRow } from '../components/SwitchRow';
import { patchSettings, readSettings, useFeedSettings, useSaveQueue, useSettingsClient } from '../hooks';
import { cardsBody, type CardsBlock } from '../schemas';

/**
 * "Review cards" (FSET-08): where the activity cards show. Two switches that save as they are flipped; every save sends
 * both (a partial body is a 422), built from the newest stored values so two quick flips cannot undo each other.
 */
export function CardsScreen() {
  return (
    <AccessGate title="Review cards">
      <CardsBody />
    </AccessGate>
  );
}

function CardsBody() {
  const query = useFeedSettings();
  const client = useSettingsClient();
  const online = useIsOnline();
  const queue = useSaveQueue('cards');

  const save = (change: Partial<CardsBlock>) =>
    queue(async () => {
      const current = readSettings(client)?.cards;
      if (!current) throw new Error('The settings are not loaded yet.');
      const block = await putCards(cardsBody(current, change));
      patchSettings(client, (s) => ({ ...s, cards: block }));
    });

  return (
    <Frame testID="cards-screen" title="Review cards" onRefresh={() => query.refetch()}>
      <QueryBody query={query} title="the card settings" rows={2}>
        {(settings) => (
          <Group footer="Activity cards only show on the day the activity is scheduled. These choices apply to everyone.">
            <Card>
              <AutoSaveSwitchRow
                testID="switch-activity-in-feed"
                icon="board"
                title="Show activity cards in the feed"
                subtitle="Today's activities appear between the posts."
                value={settings.cards.activity_in_feed}
                disabled={!online}
                onSave={(next) => save({ activity_in_feed: next })}
              />
              <AutoSaveSwitchRow
                testID="switch-activity-in-quick-actions"
                icon="sparkle"
                title="Show activity cards in Quick Actions"
                subtitle="Today's activities appear with the quick actions."
                value={settings.cards.activity_in_quick_actions}
                disabled={!online}
                onSave={(next) => save({ activity_in_quick_actions: next })}
              />
            </Card>
          </Group>
        )}
      </QueryBody>
    </Frame>
  );
}
