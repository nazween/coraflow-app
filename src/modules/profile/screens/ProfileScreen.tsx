import React, { useState } from 'react';
import { router } from 'expo-router';

import { env } from '@/env';
import { isApiError } from '@/lib/api';
import { refreshMe, useMe } from '@/lib/auth';
import { formatTime } from '@/lib/format';
import { getRegistry } from '@/lib/modules/installed';
import { useIsOnline } from '@/lib/net';
import { Banner, Card, ErrorState, ForbiddenState, Group, NavBar, Row, Screen, Section, Text } from '@/ui';

import { ChannelControl } from '../components/ChannelControl';
import { ContactCard, ContactCardSkeleton, type ContactOpener, type PhoneMode } from '../components/ContactCard';
import { EmailSheet } from '../components/EmailSheet';
import { FACTS_NOTE, FactsCard, FactsCardSkeleton } from '../components/FactsCard';
import { IslandRows, islandRows } from '../components/IslandRows';
import { PhoneSheet } from '../components/PhoneSheet';
import { ProfileHero, ProfileHeroSkeleton } from '../components/ProfileHero';
import { Rise } from '../components/Rise';
import { dotted, signinSummary } from '../components/format';
import { useChannelControl, useProfile } from '../components/hooks';
import { SECURITY_ROUTE } from './MeScreen';

const open = (route: string) => router.push(route as never);

/** Back to the Me tab, or to wherever the screen was opened from; with nothing under it (a link), to the Me tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/me' as never);
}

/**
 * The full profile (PROF-01 to PROF-06, mockup phone 13): everything the resort holds about the person, and the three things they
 * may change: the photo, the phone number and the e-mail address.
 *
 * Contact comes first because it is the only editable part and the only part with a state. HR-owned facts are plain read-only rows
 * with one line saying who can correct them. No sky here: the hero is an avatar, a name and an ID. The web's "quick actions order"
 * card is not here (people reorder on Home).
 *
 * States: loading (skeletons with the real footprint, the hero from the cached `me`), offline (the saved profile stays readable
 * under a banner; the photo, phone, e-mail and channel controls are dimmed, the link rows still work), error ("Couldn't load your
 * profile", Try again; the hero stays) and forbidden.
 */
export function ProfileScreen() {
  const me = useMe();
  const online = useIsOnline();
  const profileQuery = useProfile();
  const profile = profileQuery.data;
  const channel = useChannelControl(profile);

  const [phoneMode, setPhoneMode] = useState<PhoneMode | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  // The control that opened each sheet, for focus to go back to when it closes (plan section 10). Kept after the sheet closes:
  // the sheet reads it as it goes.
  const [phoneOpener, setPhoneOpener] = useState<ContactOpener | undefined>(undefined);
  const [emailOpener, setEmailOpener] = useState<ContactOpener | undefined>(undefined);

  const forbidden = !profile && isApiError(profileQuery.error) && profileQuery.error.isForbidden();
  const failed = !profile && !forbidden && profileQuery.isError;
  const offlineEmpty = !profile && !forbidden && !failed && !online;
  const loading = !profile && !forbidden && !failed && !offlineEmpty;

  const savedAt = profileQuery.dataUpdatedAt > 0 ? formatTime(profileQuery.dataUpdatedAt) : '';
  const retry = () => void profileQuery.refetch();
  const refresh = () => Promise.all([profileQuery.refetch(), refreshMe()]);

  const name = profile?.user.name || me?.user.name || '';
  const staffId = profile?.user.staffId || me?.user.staff_id || '';
  const line = dotted(profile?.user.position ?? me?.user.position, profile?.user.department ?? me?.user.department);
  const avatarUrl = profile?.user.avatarUrl || me?.user.avatar_url || null;

  let banner: React.ReactNode = null;
  if (profile && !online) {
    banner = (
      <Banner
        testID="profile-offline"
        tone="warn"
        icon="cloud-off"
        title={savedAt ? `Offline · profile as saved at ${savedAt}` : 'Offline · profile as saved'}
        message="Tap to try again"
        onPress={retry}
      />
    );
  } else if (profile && profileQuery.isError) {
    banner = (
      <Banner
        testID="profile-stale"
        tone="warn"
        icon="alert"
        title={savedAt ? `Couldn’t refresh · profile as saved at ${savedAt}` : 'Couldn’t refresh your profile'}
        message="Tap to try again"
        onPress={retry}
      />
    );
  }

  const rows = profile ? islandRows(profile.onIsland, (id) => getRegistry().has(id)) : [];

  return (
    <Screen
      testID="profile-screen"
      navBar={<NavBar title="Profile" leading={{ icon: 'chev-l', label: 'Back to Me', onPress: leave }} />}
      onRefresh={refresh}
    >
      {forbidden ? (
        <Group>
          <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
        </Group>
      ) : (
        <>
          <Rise index={0}>
            {name || staffId ? (
              <ProfileHero name={name} staffId={staffId} line={line} avatarUrl={avatarUrl} offline={!online} />
            ) : (
              <ProfileHeroSkeleton />
            )}
          </Rise>

          {banner ? <Group>{banner}</Group> : null}

          {failed || offlineEmpty ? (
            <Group>
              <ErrorState
                testID="profile-error"
                title="Couldn’t load your profile"
                error={offlineEmpty ? null : profileQuery.error}
                message={offlineEmpty ? 'You’re offline. Connect to load your profile.' : undefined}
                onRetry={retry}
                retrying={profileQuery.isFetching}
              />
            </Group>
          ) : null}

          {loading ? (
            <>
              <Group>
                <Section title="Contact" variant="small">
                  <ContactCardSkeleton />
                </Section>
              </Group>
              <Group>
                <Section title="Personal details" variant="small">
                  <FactsCardSkeleton />
                </Section>
              </Group>
            </>
          ) : null}

          {profile ? (
            <>
              <Rise index={1}>
                <Group footer={profile.canChangeContact ? undefined : 'Sign in with your password to change your email or phone.'}>
                  <Section title="Contact" variant="small">
                    <ContactCard
                      profile={profile}
                      offline={!online}
                      onPhone={(mode, opener) => {
                        setPhoneOpener(opener);
                        setPhoneMode(mode);
                      }}
                      onEmail={(opener) => {
                        setEmailOpener(opener);
                        setEmailOpen(true);
                      }}
                    />
                  </Section>
                </Group>
              </Rise>

              <Rise index={2}>
                <Group footer={FACTS_NOTE}>
                  <Section title="Personal details" variant="small">
                    <FactsCard profile={profile} />
                  </Section>
                </Group>
              </Rise>

              <Rise index={3}>
                <Group>
                  <Section title="Notifications" variant="small">
                    <Card>
                      <ChannelControl value={channel.value} status="ready" disabled={!online} onChange={channel.choose} />
                    </Card>
                  </Section>
                </Group>
              </Rise>

              {rows.length > 0 ? (
                <Rise index={4}>
                  <Group>
                    <Section title="On the island" variant="small">
                      <IslandRows rows={rows} onOpen={open} />
                    </Section>
                  </Group>
                </Rise>
              ) : null}
            </>
          ) : null}

          {me ? (
            <Rise index={5}>
              <Group>
                <Section title="Sign-in" variant="small">
                  <Card>
                    <Row
                      testID="signin-methods-row"
                      icon="key"
                      title="Sign-in methods"
                      subtitle={signinSummary(me.signin)}
                      onPress={() => open(SECURITY_ROUTE)}
                    />
                  </Card>
                </Section>
              </Group>
            </Rise>
          ) : null}

          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {`CoraFlow ${env.appVersion} · build ${env.buildNumber}`}
          </Text>
        </>
      )}

      <PhoneSheet
        mode={phoneMode}
        savedPhone={profile?.user.phoneNumber ?? null}
        pending={profile?.pendingPhone ?? null}
        onClose={() => setPhoneMode(null)}
        opener={phoneOpener}
      />
      <EmailSheet visible={emailOpen} current={profile?.user.email ?? null} onClose={() => setEmailOpen(false)} opener={emailOpener} />
    </Screen>
  );
}
