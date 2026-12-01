/**
 * Settings (parity rows FSMS-14 to FSMS-17): one grouped list of what an FSMS admin can change, each row saying what it holds,
 * and a pushed page for each, as the Settings screen of the mockup (screen 10). Needs `fsms.admin`: without it the screen is the
 * forbidden state, before anything is asked.
 */
import React from 'react';

import { Card, Group, Row, Section, type IconName } from '@/ui';

import { BOARD_ROUTE, useOpen } from '../../board/hooks';
import { AdminForbidden, AdminFrame, AdminLoad, loadingRows } from '../components/AdminFrame';
import { countText, equipmentText, limitsText } from '../format';
import { ADMIN_ONLY_TITLE, settingsRoute, useAccessQuery, useSettingsPage } from '../hooks';
import type { SettingsPage } from '../hooks';

const TEST_ID = 'fsms-settings';

interface PageRow {
  page: SettingsPage;
  title: string;
  icon: IconName;
  line: string;
}

/** Pressed, a row opens its page. */
function ListRow({ row, onOpen }: { row: PageRow; onOpen: (page: SettingsPage) => void }) {
  return <Row testID={`${TEST_ID}-${row.page}`} icon={row.icon} title={row.title} subtitle={row.line} onPress={() => onOpen(row.page)} />;
}

export function SettingsScreen() {
  const page = useSettingsPage();
  const access = useAccessQuery(page.admin);
  const open = useOpen();

  if (!page.admin) return <AdminForbidden title="Settings" sentence={ADMIN_ONLY_TITLE} testID={TEST_ID} fallback={BOARD_ROUTE} />;

  const settings = page.settings;
  const people = access.data?.data ?? null;
  const off = <T extends { is_active: boolean }>(rows: readonly T[]): number => rows.filter((row) => !row.is_active).length;

  const groups: { title: string; rows: PageRow[] }[] = settings
    ? [
        {
          title: 'People',
          rows: [
            {
              page: 'access',
              title: 'Access',
              icon: 'people',
              line: people
                ? `${people.length} ${people.length === 1 ? 'person' : 'people'} · ${people.filter((person) => person.can_verify).length} verify`
                : 'Who fills in which form, and who verifies',
            },
          ],
        },
        {
          title: 'Kitchens',
          rows: [
            { page: 'outlets', title: 'Outlets', icon: 'building', line: countText(settings.outlets.length, off(settings.outlets), 'outlet') },
            { page: 'forms', title: 'Forms per outlet', icon: 'clip', line: 'The kitchen forms and services of each outlet' },
            { page: 'units', title: 'Equipment', icon: 'shield', line: equipmentText(settings.units.length, off(settings.units)) },
          ],
        },
        {
          title: 'Checks',
          rows: [
            { page: 'service-times', title: 'Check times', icon: 'clock', line: 'Service starts and when each check is due' },
            { page: 'limits', title: 'Limits', icon: 'dialpad', line: limitsText(settings) },
            { page: 'checklist', title: 'Cleaning checklist', icon: 'sparkle', line: countText(settings.check_items.length, off(settings.check_items), 'area') },
            { page: 'roster', title: 'Hygiene roster', icon: 'me', line: countText(settings.staff.length, off(settings.staff), 'team member') },
          ],
        },
      ]
    : [];

  return (
    <AdminFrame
      title="Settings"
      subtitle="Food safety · FSMS admin"
      testID={TEST_ID}
      fallback={BOARD_ROUTE}
      onRefresh={() => page.query.refetch()}
      refreshing={page.query.isRefetching}
    >
      <AdminLoad
        testID={`${TEST_ID}-load`}
        error={page.query.error}
        pending={settings === null}
        paused={page.query.fetchStatus === 'paused'}
        errorTitle="Couldn't load the settings"
        onRetry={() => void page.query.refetch()}
        retrying={page.query.isRefetching}
        skeleton={loadingRows(`${TEST_ID}-load`, 8)}
      >
        {groups.map((group) => (
          <Group key={group.title}>
            <Section variant="small" title={group.title}>
              <Card>
                {group.rows.map((row) => (
                  <ListRow key={row.page} row={row} onOpen={(target) => open(settingsRoute(target))} />
                ))}
              </Card>
            </Section>
          </Group>
        ))}
        <Group footer="Changes apply to the portal and to CoraFlow, for everyone." />
      </AdminLoad>
    </AdminFrame>
  );
}

