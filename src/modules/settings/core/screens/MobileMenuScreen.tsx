import { router } from 'expo-router';
import React, { useRef } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Card, Group, LinkButton, Section, Text, useTheme, type IconName } from '@/ui';

import { saveMobileMenuItem } from '../api';
import { AccessGate, APPS_ROUTE, Frame, QueryBody } from '../components/Frame';
import { SavedTick } from '../components/SavedTick';
import { SwitchRow } from '../components/SwitchRow';
import {
  readBlock,
  refreshOverview,
  storeBlock,
  useMobileMenu,
  useSaveQueue,
  useSaveStatus,
  useSettingsClient,
  writeBlock,
} from '../hooks';
import { mobileMenuKey, overviewKey } from '../keys';
import { MENU_SECTIONS, withMenuItem, type MenuItem, type MenuSection, type MobileMenu, type Overview } from '../schemas';

const SECTION_TITLES: Record<MenuSection, string> = {
  everyone: 'EVERYONE',
  managers: 'MANAGERS AND HR',
  admin: 'ADMIN ONLY',
};

/** The icon of each More-sheet item (ADDITIONS.md 4.3 B). A key this list does not know shows the Apps glyph. */
const ICONS: Record<string, IconName> = {
  profile: 'me',
  service: 'coins',
  events: 'ticket',
  trips: 'map',
  activities: 'sparkle',
  calendar: 'cal',
  noticeboard: 'board',
  tasks: 'tasks',
  attendance_sheets: 'calcheck',
  score_predictor: 'trophy',
  my_passes: 'exit',
  password: 'asterisk',
  freedom_menu: 'menu',
  wifi: 'wifi',
  gate_pass: 'gate',
  service_charge: 'coins',
  city_ledger: 'book',
  my_room: 'bed',
  buggy: 'buggy',
  employees: 'people',
  careers: 'briefcase',
  reviews: 'starbubble',
  surveys: 'chart',
  transport: 'boat',
  city_ledger_admin: 'book',
  audit: 'clip',
  fsms: 'shield',
  guestid: 'idcard',
  guestid_devices: 'phone',
  housekeeping: 'hk',
  accommodation: 'building',
};

export const MENU_LEAD = "Choose which apps people see in the Apps tab and in the portal's More menu.";
export const MENU_NOTE = 'Apps only appear for people with the right role, whatever this switch says.';

/**
 * Mobile menu (SET-24; mockup phone 10, view B): one switch for each of the 31 apps of the More menu, in three sections by who
 * may see them. A switch saves as it is flipped and sends that key alone (the server writes only the keys it is sent). The
 * count line ("27 of 31 shown") and the top list's sub-line change at once, before the answer, and go back if the save fails.
 * One "Saved" tick sits beside the count for the whole list. The app has no preview: "See it in Apps" opens the launcher.
 */
export function MobileMenuScreen() {
  return (
    <AccessGate title="Mobile menu">
      <MobileMenuBody />
    </AccessGate>
  );
}

function MobileMenuBody() {
  const query = useMobileMenu();
  const client = useSettingsClient();
  const online = useIsOnline();
  const { space } = useTheme();
  const queue = useSaveQueue();
  const { status, track } = useSaveStatus();
  // Flips that are out or waiting their turn. While any are, a server answer is not written over the screen: it would not
  // yet include the later flips, and the rows would jump back for a moment.
  const pending = useRef(0);

  /** Puts one switch as asked in the cached menu and in the top list's count. Nothing else changes. */
  const applyLocal = (key: string, enabled: boolean) => {
    writeBlock<MobileMenu>(client, mobileMenuKey(), (menu) => withMenuItem(menu, key, enabled));
    const shown = readBlock<MobileMenu>(client, mobileMenuKey())?.shown;
    if (shown !== undefined) {
      writeBlock<Overview>(client, overviewKey(), (overview) => ({ ...overview, mobile_menu: { ...overview.mobile_menu, shown } }));
    }
  };

  const flip = (key: string, next: boolean) => {
    const before = readBlock<MobileMenu>(client, mobileMenuKey())?.items.find((item) => item.key === key)?.enabled;
    applyLocal(key, next);
    pending.current += 1;
    return track(() =>
      queue(async () => {
        try {
          const saved = await saveMobileMenuItem(key, next);
          if (pending.current === 1) {
            storeBlock(client, mobileMenuKey(), saved);
            writeBlock<Overview>(client, overviewKey(), (overview) => ({
              ...overview,
              mobile_menu: { shown: saved.shown, total: saved.total },
            }));
            refreshOverview(client);
          }
        } catch (error) {
          // The switch springs back (the row does that itself) and so do the counts.
          if (before !== undefined) applyLocal(key, before);
          throw error;
        } finally {
          pending.current -= 1;
        }
      }),
    );
  };

  return (
    <Frame testID="mobile-menu-screen" title="Mobile menu" onRefresh={() => query.refetch()}>
      <QueryBody query={query} title="the mobile menu" rows={6}>
        {(menu) => {
          // The sections that have items, in the mockup's order; the foot note sits under the last of them.
          const sections = MENU_SECTIONS.filter((section) => menu.items.some((item) => item.section === section));
          return (
          <>
            <Group>
              <Text role="body" tone="muted" style={{ marginHorizontal: space.xs }}>
                {MENU_LEAD}
              </Text>
            </Group>
            <Group>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  minHeight: space.hit,
                  marginHorizontal: space.xs,
                }}
              >
                <Text role="subhead" tone="lagoon" tabular testID="mobile-menu-count" accessibilityLiveRegion="polite">
                  {`${menu.shown} of ${menu.total} shown`}
                </Text>
                <SavedTick status={status} testID="mobile-menu-saved" />
              </View>
            </Group>
            {sections.map((section) => {
              const items = menu.items.filter((item) => item.section === section);
              return (
                <Group key={section} footer={section === sections[sections.length - 1] ? MENU_NOTE : undefined}>
                  <Section title={SECTION_TITLES[section]} variant="small">
                    <Card testID={`mobile-menu-${section}`}>
                      {items.map((item) => (
                        <MenuSwitch key={item.key} item={item} disabled={!online} onFlip={flip} />
                      ))}
                    </Card>
                  </Section>
                </Group>
              );
            })}
            <Group>
              <LinkButton
                testID="mobile-menu-see-apps"
                label="See it in Apps"
                icon="chev-r"
                accessibilityRole="link"
                accessibilityHint="Opens the Apps tab"
                onPress={() => router.navigate(APPS_ROUTE as never)}
              />
            </Group>
          </>
          );
        }}
      </QueryBody>
    </Frame>
  );
}

function MenuSwitch({ item, disabled, onFlip }: { item: MenuItem; disabled: boolean; onFlip: (key: string, next: boolean) => Promise<unknown> }) {
  return (
    <SwitchRow
      testID={`mobile-menu-${item.key}`}
      icon={ICONS[item.key] ?? 'apps'}
      title={item.label}
      subtitle={item.description || undefined}
      value={item.enabled}
      disabled={disabled}
      tick={false}
      onSave={(next) => onFlip(item.key, next)}
    />
  );
}
