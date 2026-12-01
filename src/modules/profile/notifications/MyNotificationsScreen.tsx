import React from 'react';
import { router } from 'expo-router';

import { useAppOpenChime } from '@/features/sound';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  ErrorState,
  Group,
  Icon,
  NavBar,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Spinner,
  Text,
  useTheme,
} from '@/ui';

import { PushStatusCard } from './components/PushStatusCard';
import { ToggleRow } from './components/ToggleRow';
import {
  CATEGORY_ICONS,
  CHIME_FOOTER,
  CHIME_SUBTITLE,
  CHIME_TITLE,
  LOCKED_LABEL,
  LOCKED_SUBTITLE,
  SCREEN_TITLE,
  SOUND_FOOTER,
  SOUND_SUBTITLE,
  SOUND_TITLE,
  TEST_SUBTITLE,
  TEST_TITLE,
  pushStatusHint,
} from './copy';
import { usePreferencesEditor, usePushPermission, usePushPreferences, useTestPush } from './hooks';

/** The route of this screen, opened from the Me tab. */
export const MY_NOTIFICATIONS_ROUTE = '/m/profile/notifications';

/** Back to where the screen was opened from; with nothing under it (a link), to the Me tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/me');
}

/**
 * "Notifications & sounds" (route `/m/profile/notifications`): the person's own say over their pushes. Every account can open it.
 *
 *  - This phone: whether the system lets CoraFlow send notifications, with the button that fixes it ("Open Settings" or "Allow").
 *  - Sound: one switch for the notification sound (the server's `sound`).
 *  - Notify me about: one switch per group, with the server's labels and order. "General" (birthdays, announcements, security and
 *    system notices) is shown locked: it can never be muted.
 *  - App sounds: "Play a chime when the app opens", a switch kept on this phone only.
 *  - Send a test notification: one push to the person's own phones, and the way it ended in words.
 *
 * The server-side switches save as they are flipped (debounced, optimistic, rolled back with a toast on an error); see
 * `usePreferencesEditor`. They need a connection, so they are dimmed offline; the chime switch is local and always works. The
 * push status and the chime do not wait for the read of the server's answer, so they show at once.
 */
export function MyNotificationsScreen() {
  const { space } = useTheme();
  const online = useIsOnline();
  const query = usePushPreferences();
  const editor = usePreferencesEditor(query.data);
  const permission = usePushPermission();
  const chime = useAppOpenChime();
  const test = useTestPush();
  const { view } = editor;

  const refresh = () => Promise.all([query.refetch(), permission.refresh()]);

  return (
    <Screen
      testID="my-notifications-screen"
      onRefresh={refresh}
      navBar={<NavBar title={SCREEN_TITLE} leading={{ icon: 'chev-l', label: 'Back to Me', onPress: leave }} />}
    >
      {online ? null : (
        <Group>
          <Banner
            tone="warn"
            icon="cloud-off"
            title="Offline · settings can't be changed"
            message="Your choices stay readable. The chime works offline."
            testID="offline-note"
          />
        </Group>
      )}

      <Group footer={permission.permission === undefined ? undefined : pushStatusHint(permission.permission)}>
        <Section title="This phone" variant="small">
          <PushStatusCard
            permission={permission.permission}
            busy={permission.busy}
            onAllow={() => void permission.allow()}
            onOpenSettings={() => void permission.openSettings()}
          />
        </Section>
      </Group>

      {view ? (
        <>
          <Group footer={SOUND_FOOTER}>
            <Section title="Sound" variant="small">
              <Card testID="sound-card">
                <ToggleRow
                  testID="sound-toggle"
                  icon="bell"
                  title={SOUND_TITLE}
                  subtitle={SOUND_SUBTITLE}
                  value={view.sound}
                  onChange={editor.setSound}
                  disabled={!online}
                />
              </Card>
            </Section>
          </Group>

          <Group footer="Muted notifications still appear in your Inbox.">
            <Section title="Notify me about" variant="small">
              <Card testID="categories-card">
                {view.categories.map((category) =>
                  category.locked ? (
                    <Row
                      key={category.key}
                      testID={`category-${category.key}`}
                      icon={CATEGORY_ICONS[category.key]}
                      title={category.label}
                      subtitle={LOCKED_SUBTITLE}
                      accessibilityLabel={LOCKED_LABEL}
                      chevron={false}
                      trailing={<Icon name="lock" size={18} />}
                    />
                  ) : (
                    <ToggleRow
                      key={category.key}
                      testID={`category-${category.key}`}
                      icon={CATEGORY_ICONS[category.key]}
                      title={category.label}
                      value={category.enabled}
                      onChange={(next) => editor.setCategory(category.key, next)}
                      disabled={!online}
                    />
                  ),
                )}
              </Card>
            </Section>
          </Group>
        </>
      ) : query.isError || query.fetchStatus === 'paused' ? (
        <Group>
          <ErrorState
            testID="preferences-error"
            title="Couldn't load your notification settings"
            error={query.isError ? query.error : { code: 'network', status: 0 }}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </Group>
      ) : (
        <Group testID="preferences-loading">
          <SkeletonRow count={4} card />
        </Group>
      )}

      <Group footer={CHIME_FOOTER}>
        <Section title="App sounds" variant="small">
          <Card testID="app-sounds-card">
            <ToggleRow
              testID="chime-toggle"
              icon="sparkle"
              title={CHIME_TITLE}
              subtitle={CHIME_SUBTITLE}
              value={chime.enabled}
              onChange={(next) => void chime.change(next)}
              disabled={!chime.loaded}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Test" variant="small">
          <Card testID="test-card">
            <Row
              testID="test-push-row"
              icon="msg"
              title={TEST_TITLE}
              subtitle={TEST_SUBTITLE}
              chevron={false}
              disabled={!online}
              accessibilityRole="button"
              accessibilityState={{ busy: test.sending }}
              trailing={test.sending ? <Spinner size={16} thickness={2} /> : undefined}
              onPress={() => void test.send()}
            />
          </Card>
        </Section>
        {test.message ? (
          <Text
            role="caption"
            tone="muted"
            testID="test-push-result"
            accessibilityLiveRegion="polite"
            style={{ marginTop: space.sm, marginHorizontal: space.xs }}
          >
            {test.message}
          </Text>
        ) : null}
      </Group>
    </Screen>
  );
}
