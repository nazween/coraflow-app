import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { useMe, useSession } from '@/lib/auth';
import { GROUP_ORDER, GROUP_TITLES, searchModules, useCaps, type ModuleGroup, type ModuleManifest, type Registry } from '@/lib/modules';
import { getRegistry } from '@/lib/modules/installed';
import { SearchField } from '@/ui/controls/SearchField';
import { EmptyState } from '@/ui/feedback/EmptyState';
import { Icon, isIconName, type IconName } from '@/ui/Icon';
import { Group } from '@/ui/layout/Group';
import { NavBar } from '@/ui/layout/NavBar';
import { Screen, TAB_BAR_CLEARANCE } from '@/ui/layout/Screen';
import { Section } from '@/ui/layout/Section';
import { Text } from '@/ui/primitives/Text';
import { resolveAccent } from '@/ui/signature/accents';
import { Tile } from '@/ui/signature/Tile';
import { useTheme } from '@/ui/theme';

import { useRecentApps } from './recentApps';

/** The person's role as the "Showing apps for ..." line says it. */
export function roleLabel(role: string | null | undefined): string {
  switch (role) {
    case 'Admin':
      return 'Admin';
    case 'HOD':
      return 'Head of Department';
    case 'Security':
      return 'Security';
    case 'Employee':
      return 'Employee';
    default:
      return role && role.trim() !== '' ? role.trim() : 'you';
  }
}

/** The icon of a manifest; a name the icon set does not have shows a dashed circle instead of nothing. */
function iconOf(manifest: ModuleManifest): IconName {
  return isIconName(manifest.icon) ? manifest.icon : 'circle-dash';
}

interface TileGridProps {
  modules: readonly ModuleManifest[];
  query: string;
  testPrefix: string;
  onOpen: (manifest: ModuleManifest) => void;
}

/** Four tiles to a row, as in the mockup. Each wears the brand accent of its app (module, then icon, then launcher group). */
function TileGrid({ modules, query, testPrefix, onOpen }: TileGridProps) {
  return (
    <View style={styles.grid}>
      {modules.map((manifest) => (
        <Tile
          key={manifest.id}
          testID={`${testPrefix}-${manifest.id}`}
          icon={iconOf(manifest)}
          accent={resolveAccent({ module: manifest.id, icon: manifest.icon, group: manifest.group })}
          label={manifest.title}
          query={query}
          onPress={() => onOpen(manifest)}
          style={styles.cell}
        />
      ))}
    </View>
  );
}

export interface AppsScreenProps {
  /** The registry to read. Defaults to the shared one; tests pass their own. */
  registry?: Registry;
  /** Called after an app was chosen, with the route that is opened (tests). */
  onOpened?: (route: string) => void;
}

/**
 * The Apps tab, the launcher (mockup screen 3; HOME-04): a search field with Cancel, the line "Showing apps for <role>", the
 * last four apps opened, and the apps the person may open in four groups (Everyday, Operations, People, Admin), four
 * tiles to a row, each in the brand accent of its app (`resolveAccent`: teal for passes, gold for money and so on). A tile opens
 * the manifest's `entry`. The list is `registry.visibleModules(caps)`: the server decides who sees
 * what, this screen only hides what the person may not open. Typing filters by title and keywords and underlines the match;
 * a query with no match says so.
 */
export function AppsScreen({ registry: given, onOpened }: AppsScreenProps = {}) {
  const registry = given ?? getRegistry();
  const router = useRouter();
  const caps = useCaps();
  const me = useMe();
  const { user } = useSession();
  const { color, space } = useTheme();
  const { recent, record } = useRecentApps();
  const [query, setQuery] = useState('');

  const visible = useMemo(() => registry.visibleModules(caps), [registry, caps]);
  const matches = useMemo(() => searchModules(query, visible), [query, visible]);
  const trimmed = query.trim();

  const groups = useMemo(() => {
    const shown = new Set(matches.map((manifest) => manifest.id));
    return GROUP_ORDER.map((group: ModuleGroup) => ({
      group,
      title: GROUP_TITLES[group],
      modules: visible.filter((manifest) => manifest.group === group && shown.has(manifest.id)),
    })).filter((entry) => entry.modules.length > 0);
  }, [matches, visible]);

  const recentModules = useMemo(
    () => recent.map((id) => visible.find((manifest) => manifest.id === id)).filter((m): m is ModuleManifest => m !== undefined),
    [recent, visible],
  );

  const open = (manifest: ModuleManifest) => {
    record(manifest.id);
    const entry = manifest.entry;
    // A module that fills a tab opens that tab; any other entry is a screen on top.
    if (entry.startsWith('/(tabs)/')) router.navigate(entry as never);
    else router.push(entry as never);
    onOpened?.(entry);
  };

  const role = roleLabel(me?.user.role ?? user?.role);

  return (
    <Screen testID="apps-screen" navBar={<NavBar title="Apps" largeTitle />} bottomInset={TAB_BAR_CLEARANCE}>
      <Group>
        {visible.length > 0 ? (
          <SearchField
            testID="apps-search"
            value={query}
            onChange={setQuery}
            placeholder={`Search ${visible.length} ${visible.length === 1 ? 'app' : 'apps'}`}
            accessibilityLabel="Search apps"
            style={{ marginBottom: space.sm }}
          />
        ) : null}
        <View style={styles.permission} testID="apps-role-line">
          <Icon name="shield" size={16} color={color.muted} />
          <Text role="caption" tone="muted">{`Showing apps for ${role}`}</Text>
        </View>
        <Text
          role="caption"
          tone="muted"
          accessibilityLiveRegion="polite"
          testID="apps-count"
          style={trimmed !== '' && matches.length > 0 ? styles.count : styles.countHidden}
        >
          {trimmed !== '' && matches.length > 0 ? `${matches.length} of ${visible.length} apps` : ''}
        </Text>
      </Group>

      {visible.length === 0 ? (
        <Group>
          <EmptyState
            testID="apps-none"
            icon="apps"
            tone="fill"
            title="No apps yet"
            message="The apps you can use appear here as soon as they are available to you."
          />
        </Group>
      ) : matches.length === 0 ? (
        <Group>
          <EmptyState
            testID="apps-empty"
            icon="search"
            tone="fill"
            title={`No apps match “${trimmed}”`}
            message={'Try “pass”, “room” or “food”. Some apps only appear for certain roles.'}
          />
        </Group>
      ) : (
        <>
          {trimmed === '' && recentModules.length > 0 ? (
            <Group>
              <Section title="Recent" variant="small" testID="apps-recent">
                <TileGrid modules={recentModules} query="" testPrefix="recent" onOpen={open} />
              </Section>
            </Group>
          ) : null}
          {groups.map((entry) => (
            <Group key={entry.group}>
              <Section title={entry.title} variant="small" testID={`apps-group-${entry.group}`}>
                <TileGrid modules={entry.modules} query={trimmed} testPrefix="app" onOpen={open} />
              </Section>
            </Group>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  permission: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 4 },
  count: { marginHorizontal: 4, marginTop: 4 },
  countHidden: { height: 0, width: 0, overflow: 'hidden' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '25%' },
});
