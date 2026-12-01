import React from 'react';
import { useRouter } from 'expo-router';

import { EmptyState } from '@/ui/feedback/EmptyState';
import { Group } from '@/ui/layout/Group';
import { NavBar } from '@/ui/layout/NavBar';
import { Screen } from '@/ui/layout/Screen';

/**
 * A route that does not exist (a link from an old version, a typo in a push route). It says so and goes back to the
 * start; "/" is the shell's gate, which sends the person to the right place for their session.
 */
export function NotFoundScreen() {
  const router = useRouter();
  return (
    <Screen testID="not-found-screen" navBar={<NavBar title="Not found" largeTitle />}>
      <Group>
        <EmptyState
          icon="search"
          tone="fill"
          title="That page isn't available"
          message="The link may be from an older version of the app."
          action={{ label: 'Go to Home', onPress: () => router.replace('/') }}
        />
      </Group>
    </Screen>
  );
}
