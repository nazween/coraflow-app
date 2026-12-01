/**
 * Settings (`/m/audit/settings`). One grouped list. Each row opens its own screen. What is listed follows the
 * permissions: system settings and users need `audit.settings`. Mail stays on the website.
 */
import React from 'react';

import { Card, ForbiddenState, Group, Row, Section, type IconName } from '@/ui';

import { AUDIT_HOME } from '../../core/routes';
import { useGoBack, useOpen } from '../../core/hooks';
import { InsightFrame } from '../components/Parts';
import { useInsightAccess } from '../hooks';
import { AUDIT_SETTINGS_ROUTE, EMAIL_TEMPLATES_ROUTE, LOCATIONS_ROUTE, NOTIFICATIONS_ROUTE, SYSTEM_SETTINGS_ROUTE, USERS_ROUTE } from '../routes';
import { settingsSections, type SettingsSectionId } from '../schemas';

const ICONS: Record<SettingsSectionId, IconName> = {
  locations: 'pin',
  audit: 'gear',
  system: 'building',
  notifications: 'bell',
  users: 'people',
  email: 'mail',
};

const ROUTES: Record<SettingsSectionId, string> = {
  locations: LOCATIONS_ROUTE,
  audit: AUDIT_SETTINGS_ROUTE,
  system: SYSTEM_SETTINGS_ROUTE,
  notifications: NOTIFICATIONS_ROUTE,
  users: USERS_ROUTE,
  email: EMAIL_TEMPLATES_ROUTE,
};

const GROUPS: { title: string; ids: readonly SettingsSectionId[] }[] = [
  { title: 'Places', ids: ['locations'] },
  { title: 'Audit', ids: ['audit', 'system'] },
  { title: 'Messages', ids: ['notifications', 'email'] },
  { title: 'People', ids: ['users'] },
];

export function SettingsScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const sections = settingsSections(access);

  return (
    <InsightFrame title="Settings" testID="audit-settings" onBack={goBack}>
      {sections.length === 0 ? (
        <Group>
          <ForbiddenState testID="audit-settings-forbidden" />
        </Group>
      ) : (
        <>
          {GROUPS.map((group) => {
            const rows = group.ids.flatMap((id) => sections.filter((section) => section.id === id));
            if (rows.length === 0) return null;
            const last = group.title === 'People' || (group.title === 'Messages' && !sections.some((section) => section.id === 'users'));
            return (
              <Group key={group.title} testID={`audit-settings-${group.title.toLowerCase()}`} footer={last ? 'Mail server settings are managed on the website' : undefined}>
                <Section title={group.title} variant="small" />
                <Card>
                  {rows.map((section) => (
                    <Row
                      key={section.id}
                      testID={`audit-settings-${section.id}`}
                      icon={ICONS[section.id]}
                      title={section.title}
                      subtitle={section.subtitle}
                      chevron
                      onPress={() => open(ROUTES[section.id])}
                      accessibilityLabel={section.title}
                    />
                  ))}
                </Card>
              </Group>
            );
          })}
        </>
      )}
    </InsightFrame>
  );
}
