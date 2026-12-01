import React from 'react';

import { useMe } from '@/lib/auth';
import { useCaps } from '@/lib/modules';
import { Banner, Card, Group, Pill, Section, type IconName } from '@/ui';

import { AccessGate, APPS_ROUTE, Frame, go } from '../components/Frame';
import { SettingsRow } from '../components/SettingsRow';
import { useOverview, useWhatsAppStatus } from '../hooks';
import type { Overview } from '../schemas';
import {
  brandingSubtitle,
  calendarSubtitle,
  emailAuthSubtitle,
  feedSubtitle,
  gatePassSubtitle,
  generalSubtitle,
  mobileMenuSubtitle,
  notificationsSubtitle,
  permissionsSubtitle,
  scraperSubtitle,
  securitySubtitle,
} from '../subtitles';
import { whatsappPill } from '../whatsapp';

interface RowDef {
  id: string;
  title: string;
  icon: IconName;
  route: string;
  /** The capability that shows the row; none means every Admin of Settings sees it. */
  cap?: string;
  /** The live sub-line from GET /admin/settings. */
  live?: (overview: Overview) => string;
  /** The row's own words, for a row that has nothing live in the overview. */
  fixed?: string;
}

interface GroupDef {
  title: string;
  rows: RowDef[];
}

/** The four groups of the mockup's top list (ADDITIONS.md 4.3) and where each row goes. */
export const GROUPS: GroupDef[] = [
  {
    title: 'RESORT',
    rows: [
      { id: 'general', title: 'General', icon: 'building', route: '/m/settings/general', live: generalSubtitle },
      { id: 'calendar', title: 'Calendar', icon: 'cal', route: '/m/settings/calendar', live: calendarSubtitle },
      { id: 'branding', title: 'Branding', icon: 'sparkle', route: '/m/settings/branding', live: brandingSubtitle },
    ],
  },
  {
    title: 'MESSAGES AND FEED',
    rows: [
      { id: 'notifications', title: 'Notifications', icon: 'bell', route: '/m/settings/notifications', live: notificationsSubtitle },
      {
        id: 'email_authentication',
        title: 'Email authentication',
        icon: 'mail',
        route: '/m/settings/email-authentication',
        cap: 'settings.email_auth',
        live: emailAuthSubtitle,
      },
      { id: 'feed', title: 'Feed', icon: 'feed', route: '/m/feed_settings', live: feedSubtitle },
      { id: 'scraper', title: 'Scraper', icon: 'starbubble', route: '/m/settings/scraper', live: scraperSubtitle },
    ],
  },
  {
    title: 'PEOPLE AND SECURITY',
    rows: [
      { id: 'permissions', title: 'Permissions', icon: 'people', route: '/m/settings/permissions', live: permissionsSubtitle },
      { id: 'security', title: 'Security', icon: 'shield', route: '/m/settings/security', live: securitySubtitle },
      { id: 'gate_pass', title: 'Gate pass flow', icon: 'gate', route: '/m/settings/gate-pass', live: gatePassSubtitle },
      {
        id: 'guest_id_devices',
        title: 'Guest ID devices',
        icon: 'phone',
        route: '/m/guest_id_devices',
        cap: 'guest_id_devices.access',
        fixed: 'Approve the phones that open Guest ID',
      },
      {
        id: 'activity_log',
        title: 'Activity log',
        icon: 'history',
        route: '/m/activity_log/users',
        cap: 'activity_log.access',
        fixed: 'Who did what, and when',
      },
      {
        id: 'signin_log',
        title: 'Sign-in log',
        icon: 'key',
        route: '/m/activity_log/signins',
        cap: 'activity_log.access',
        fixed: 'Recent sign-ins and sign-in changes',
      },
    ],
  },
  {
    title: 'APP',
    rows: [{ id: 'mobile_menu', title: 'Mobile menu', icon: 'apps', route: '/m/settings/mobile-menu', live: mobileMenuSubtitle }],
  },
];

export const FOOTER = 'Changes apply to the portal and to CoraFlow, for everyone.';

/**
 * Settings (SET-01), the Admin's top list (mockup phone 10, view A): four groups of rows, each with an icon, a title, a live
 * sub-line and a chevron. The sub-lines come from `GET /admin/settings` and are skeletons while it loads; when it cannot be
 * read the rows stay (every detail screen reads its own data) and a banner offers "Try again". The Notifications row carries a
 * capsule with the WhatsApp state from the server's 30-second cache; a failed or missing answer never holds up the list.
 * Rows that need another capability are not drawn without it.
 */
export function SettingsHomeScreen() {
  return (
    <AccessGate title="Settings" backTo={APPS_ROUTE} backLabel="Back to Apps">
      <SettingsHome />
    </AccessGate>
  );
}

function SettingsHome() {
  const caps = useCaps();
  const me = useMe();
  const overview = useOverview();
  const whatsapp = useWhatsAppStatus();

  const summary = overview.data;
  // Before the first answer the sub-lines are skeletons. Offline, or after a failed request, there is nothing to wait for.
  const loading = summary === undefined && !overview.isError && overview.fetchStatus !== 'paused';
  const unavailable = summary === undefined && !loading;

  const role = me?.user.role;
  const subtitle = role ? `Cora Cora Maldives · ${role}` : 'Cora Cora Maldives';

  // The newest check wins: when it failed, an older answer still in the cache must not show (acceptance 4).
  const pill = whatsappPill(whatsapp.isError ? undefined : whatsapp.data, whatsapp.isError);
  const capsule = <Pill testID="whatsapp-pill" label={pill.label} icon={pill.icon} tone={pill.tone} />;

  const refresh = async () => {
    await Promise.all([overview.refetch(), whatsapp.refetch()]);
  };

  return (
    <Frame testID="settings-screen" title="Settings" large subtitle={subtitle} backTo={APPS_ROUTE} backLabel="Back to Apps" onRefresh={refresh}>
      {unavailable ? (
        <Group>
          <Banner
            testID="settings-summary-error"
            tone="warn"
            icon="info"
            title="Couldn't load the summary"
            message="The settings below still open."
            action={{ label: 'Try again', onPress: () => void overview.refetch(), loading: overview.isFetching }}
          />
        </Group>
      ) : null}

      {GROUPS.map((group, index) => {
        const rows = group.rows.filter((row) => !row.cap || caps.can(row.cap));
        if (rows.length === 0) return null;
        const last = index === GROUPS.length - 1;
        return (
          <Group key={group.title} footer={last ? FOOTER : undefined}>
            <Section title={group.title} variant="small">
              <Card>
                {rows.map((row) => {
                  const text = row.fixed ?? (summary && row.live ? row.live(summary) : null);
                  return (
                    <SettingsRow
                      key={row.id}
                      testID={`settings-row-${row.id}`}
                      title={row.title}
                      icon={row.icon}
                      subtitle={text}
                      loading={row.fixed === undefined && loading}
                      trailing={row.id === 'notifications' ? capsule : undefined}
                      // A screen reader hears the capsule too: the state is a word as well as a colour.
                      accessibilityHint={row.id === 'notifications' ? [text, `WhatsApp: ${pill.label}`].filter(Boolean).join('. ') : undefined}
                      onPress={() => go(row.route)}
                    />
                  );
                })}
              </Card>
            </Section>
          </Group>
        );
      })}
    </Frame>
  );
}
