import React from 'react';
import { View } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/ui/overlays/TabBar';
import { useTheme } from '@/ui/theme';

import { ConnectionBanner } from './ConnectionBanner';
import { useInboxBadge } from './useInboxBadge';

/** The five tabs, in the order the bar shows them. Home, Feed, Inbox and Me are filled by modules; Apps is the launcher. */
export const TAB_SCREENS = [
  { name: 'home', title: 'Home' },
  { name: 'feed', title: 'Feed' },
  { name: 'apps', title: 'Apps' },
  { name: 'inbox', title: 'Inbox' },
  { name: 'me', title: 'Me' },
] as const;

/**
 * The tab navigator with the app's glass tab bar. The Inbox tab carries `counts.badge` of `GET /inbox/counts` (the number the
 * server counts for the whole Inbox; nothing until a module declares an Inbox section), and the offline banner floats over
 * every tab.
 */
export function TabsLayout() {
  const { color } = useTheme();
  const badge = useInboxBadge();

  return (
    <View testID="tabs-layout" style={{ flex: 1, backgroundColor: color.bg }}>
      <Tabs
        tabBar={(props) => <TabBar {...props} />}
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}
      >
        {TAB_SCREENS.map((tab) => (
          <Tabs.Screen
            key={tab.name}
            name={tab.name}
            options={{ title: tab.title, tabBarBadge: tab.name === 'inbox' && badge > 0 ? badge : undefined }}
          />
        ))}
      </Tabs>
      <ConnectionBanner />
    </View>
  );
}
