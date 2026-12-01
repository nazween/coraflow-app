import React from 'react';

import { EmptyState } from '@/ui/feedback/EmptyState';
import { Group } from '@/ui/layout/Group';
import { NavBar } from '@/ui/layout/NavBar';
import { Screen, TAB_BAR_CLEARANCE } from '@/ui/layout/Screen';
import type { IconName } from '@/ui/Icon';

export type FilledSlot = 'home' | 'feed' | 'inbox' | 'me';

const SLOTS: Record<FilledSlot, { title: string; icon: IconName }> = {
  home: { title: 'Home', icon: 'home' },
  feed: { title: 'Feed', icon: 'feed' },
  inbox: { title: 'Inbox', icon: 'inbox' },
  me: { title: 'Me', icon: 'me' },
};

export const PLACEHOLDER_TITLE = 'Coming in this build soon';

/**
 * What a tab shows while no module fills it. Home, Feed, Inbox and Me are filled by the modules of the waves
 * (`tab: {slot, component}` in a manifest); until then the tab says so instead of staying blank.
 */
export function TabPlaceholder({ slot }: { slot: FilledSlot }) {
  const { title, icon } = SLOTS[slot];
  return (
    <Screen testID={`tab-placeholder-${slot}`} navBar={<NavBar title={title} largeTitle />} bottomInset={TAB_BAR_CLEARANCE}>
      <Group>
        <EmptyState
          icon={icon}
          tone="fill"
          title={PLACEHOLDER_TITLE}
          message={`The ${title} tab fills in as soon as its part of the app is installed.`}
        />
      </Group>
    </Screen>
  );
}
