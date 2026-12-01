import React from 'react';
import { router } from 'expo-router';

import { env } from '@/env';
import { refreshMe, useIsSharedDevice, useMe } from '@/lib/auth';
import { useIsOnline } from '@/lib/net';
import { Card, Group, NavBar, Row, Screen, Section, SkeletonRow, TAB_BAR_CLEARANCE, Text, useTheme } from '@/ui';

import { ChannelControl } from '../components/ChannelControl';
import { LegalRows } from '../components/LegalRows';
import { NameCard, NameCardSkeleton } from '../components/NameCard';
import { PhoneSettings } from '../components/PhoneSettings';
import { Rise } from '../components/Rise';
import { SignOutRow } from '../components/SignOutRow';
import { SigninSummary } from '../components/SigninSummary';
import { dotted, roleLabelOf, type SigninRowKey } from '../components/format';
import { useChannelControl, useProfile } from '../components/hooks';
import { ROW_SUBTITLE as NOTIFICATIONS_ROW_SUBTITLE, ROW_TITLE as NOTIFICATIONS_ROW_TITLE } from '../notifications/copy';

/** The routes the Me tab opens. The security screen belongs to task A-APP-41: it is reached by route only. */
export const PROFILE_ROUTE = '/m/profile';
export const PASSWORD_ROUTE = '/m/profile/password';
export const SECURITY_ROUTE = '/m/profile/security';
/** "Notifications & sounds": the person's own mute list, sound switch, app-open chime and test push (task Y-APP-05). */
export const NOTIFICATIONS_ROUTE = '/m/profile/notifications';

/** On a shared phone the shell floats its End shift button over the bottom of this tab; the last row must clear it. */
const END_SHIFT_ROOM = 70;

const open = (route: string) => router.push(route as never);

/**
 * The Me tab (mockup phone 8): the person's own corner. Who they are (the name card opens the full profile), how they sign in,
 * the settings of this phone (Appearance: System, Light or Dark, and the Face ID unlock), the notification channel, the two pages
 * of the website that the store asks for (privacy policy, delete my account), Sign out and the version.
 *
 * The name card and "How you sign in" are built from the `me` the app already holds, so they show at once and offline. The
 * channel and the two web addresses come from `GET /me/profile`, which the full profile screen shares (one request): until it has
 * been read the channel row shows its skeleton, and the two page rows wait. Offline, a saved profile stays readable and the
 * channel cannot be changed.
 *
 * On a shared phone (the gate phone) there is no sign-in summary beyond the password, no Face ID row and no Sign out row: the
 * shell's End shift button takes their place. Appearance stays: it belongs to the phone.
 */
export function MeScreen() {
  const me = useMe();
  const shared = useIsSharedDevice();
  const online = useIsOnline();
  const { space } = useTheme();
  const profileQuery = useProfile();
  const profile = profileQuery.data;
  const channel = useChannelControl(profile);

  const refresh = () => Promise.all([profileQuery.refetch(), refreshMe()]);

  const channelStatus = profile ? 'ready' : profileQuery.isError || !online ? 'error' : 'loading';

  const openSignin = (key: SigninRowKey) => open(key === 'password' ? PASSWORD_ROUTE : SECURITY_ROUTE);

  return (
    <Screen
      testID="me-screen"
      navBar={<NavBar title="Me" largeTitle />}
      bottomInset={TAB_BAR_CLEARANCE + (shared ? END_SHIFT_ROOM : 0)}
      onRefresh={refresh}
    >
      {me ? (
        <>
          <Rise index={0}>
            <Group>
              <NameCard
                name={me.user.name}
                staffId={me.user.staff_id}
                line={dotted(profile?.user.department ?? me.user.department, profile?.user.roleLabel ?? roleLabelOf(me.user.role))}
                avatarUrl={me.user.avatar_url || null}
                onPress={() => open(PROFILE_ROUTE)}
              />
            </Group>
          </Rise>

          <Rise index={1}>
            <Group>
              <Section title="How you sign in" variant="small">
                <SigninSummary signin={me.signin} onOpen={openSignin} />
              </Section>
            </Group>
          </Rise>

          <Rise index={2}>
            <PhoneSettings />
          </Rise>

          <Rise index={3}>
            <Group>
              <Section title="Notifications" variant="small">
                <Card>
                  <ChannelControl
                    value={channel.value}
                    status={channelStatus}
                    error={profileQuery.error}
                    disabled={!online}
                    onChange={channel.choose}
                    onRetry={() => void profileQuery.refetch()}
                  />
                  <Row
                    testID="notifications-sounds-row"
                    icon="bell"
                    title={NOTIFICATIONS_ROW_TITLE}
                    subtitle={NOTIFICATIONS_ROW_SUBTITLE}
                    onPress={() => open(NOTIFICATIONS_ROUTE)}
                    accessibilityHint="Opens your notification and sound settings"
                  />
                </Card>
              </Section>
            </Group>
          </Rise>

          <Rise index={4}>
            <Group>
              <Section title="About" variant="small">
                <LegalRows links={profile?.links ?? null} />
              </Section>
            </Group>
          </Rise>

          {shared ? null : (
            <Rise index={5}>
              <Group>
                <SignOutRow />
              </Group>
            </Rise>
          )}

          <Text role="caption" tone="muted" testID="version-footer" style={{ textAlign: 'center', marginHorizontal: space.lg }}>
            {`CoraFlow ${env.appVersion} · build ${env.buildNumber}`}
          </Text>
        </>
      ) : (
        <>
          <Group>
            <NameCardSkeleton />
          </Group>
          <Group>
            <Card>
              <SkeletonRow count={3} />
            </Card>
          </Group>
        </>
      )}
    </Screen>
  );
}
