import React from 'react';

import { useIsOnline } from '@/lib/net';
import { Card, Group, Section, type IconName } from '@/ui';

import { putReactions } from '../api';
import { AccessGate, Frame } from '../components/Frame';
import { QueryBody } from '../components/QueryBody';
import { AutoSaveSwitchRow } from '../components/SwitchRow';
import { patchSettings, readSettings, useFeedSettings, useSaveQueue, useSettingsClient } from '../hooks';
import { reactionsBody, type ReactionKey, type ReactionsBlock } from '../schemas';

/** The six kinds of feed item that can be liked, in the order of the web page. */
const KINDS: readonly { key: Exclude<ReactionKey, 'enabled'>; title: string; subtitle: string; icon: IconName }[] = [
  { key: 'posts_enabled', title: 'Staff posts', subtitle: 'Announcements and general posts', icon: 'comment' },
  { key: 'reviews_enabled', title: 'Reviews', subtitle: 'TripAdvisor and Google reviews', icon: 'starbubble' },
  { key: 'trips_enabled', title: 'Trips', subtitle: 'Shopping and excursion trips', icon: 'map' },
  { key: 'events_enabled', title: 'Events', subtitle: 'Resort events', icon: 'ticket' },
  { key: 'activities_enabled', title: 'Activities', subtitle: "Today's activities", icon: 'sparkle' },
  { key: 'instagram_enabled', title: 'Instagram posts', subtitle: 'Posts from the resort account', icon: 'camera' },
];

/**
 * Reactions (FSET-09): a master switch and one switch for each kind of feed item. Each switch saves as it is flipped, and
 * every save sends all seven booleans (a partial body is a 422 on the server, and the website would switch the missing
 * ones off). The body is built from the newest stored block, one save at a time, so two quick flips both stay.
 */
export function ReactionsScreen() {
  return (
    <AccessGate title="Reactions">
      <ReactionsBody />
    </AccessGate>
  );
}

function ReactionsBody() {
  const query = useFeedSettings();
  const client = useSettingsClient();
  const online = useIsOnline();
  const queue = useSaveQueue('reactions');

  const save = (change: Partial<ReactionsBlock>) =>
    queue(async () => {
      const current = readSettings(client)?.reactions;
      if (!current) throw new Error('The settings are not loaded yet.');
      const block = await putReactions(reactionsBody(current, change));
      patchSettings(client, (s) => ({ ...s, reactions: block }));
    });

  return (
    <Frame testID="reactions-screen" title="Reactions" onRefresh={() => query.refetch()}>
      <QueryBody query={query} title="reactions" rows={4}>
        {({ reactions }) => (
          <>
            <Group footer="Turn this off to hide likes everywhere, whatever the switches below say.">
              <Card>
                <AutoSaveSwitchRow
                  testID="switch-reactions-master"
                  icon="heart"
                  title="Reactions"
                  subtitle="Let people like feed items"
                  value={reactions.enabled}
                  disabled={!online}
                  onSave={(next) => save({ enabled: next })}
                />
              </Card>
            </Group>
            <Group footer="Applies while reactions are on.">
              <Section title="LIKES ON" variant="small">
                <Card>
                  {KINDS.map((kind) => (
                    <AutoSaveSwitchRow
                      key={kind.key}
                      testID={`switch-${kind.key}`}
                      icon={kind.icon}
                      title={kind.title}
                      subtitle={kind.subtitle}
                      value={reactions[kind.key]}
                      disabled={!online}
                      onSave={(next) => save({ [kind.key]: next })}
                    />
                  ))}
                </Card>
              </Section>
            </Group>
          </>
        )}
      </QueryBody>
    </Frame>
  );
}
