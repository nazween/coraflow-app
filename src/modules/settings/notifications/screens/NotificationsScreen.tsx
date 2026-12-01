import { useQueryClient } from '@tanstack/react-query';
import React, { useRef, useState } from 'react';
import type { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Card, Group, Row, Section } from '@/ui';

import { saveChannels, saveExitPass } from '../api';
import { AccessGate, Frame, QueryBody, go } from '../components/Frame';
import { SwitchRow } from '../components/SwitchRow';
import { TestMessageSheet } from '../components/TestMessageSheet';
import { WhatsAppCard } from '../components/WhatsAppCard';
import { readSettings, refreshStatus, storeSettings, useNotificationSettings, useSaveQueue } from '../hooks';
import { whatsappKey } from '../keys';
import { channelsBody, exitPassBody, type Channels, type ExitPassChannels } from '../schemas';

export const GATEWAY_ROUTE = '/m/settings/notifications/gateway';

/**
 * Notifications (SET-03 to SET-09), the screen of mockup phone 10, view C: the WhatsApp connection card, the CHANNELS and
 * EXIT PASS switches and the TOOLS rows.
 *
 * The switches save as they are flipped and every save sends BOTH booleans of its group (a partial body is a 422 on the
 * server). SMS has no gateway, so its row is shown switched off and cannot be flipped. Everything needs a connection: offline,
 * the switches, both WhatsApp buttons and both tool rows are disabled and the values stay readable.
 *
 * Because a save carries the other switch of its group as the screen knows it, a flip is accepted only on values the server
 * gave in its last answer: while the settings are being read again, or when that read failed (the old values stay on screen),
 * the switches are locked. Otherwise a value changed elsewhere (on the website) would be written back.
 */
export const SETTINGS_NOT_REFRESHED = "Couldn't refresh these settings, so the switches are locked. Pull down to try again.";
export function NotificationsScreen() {
  return (
    <AccessGate title="Notifications">
      <NotificationsBody />
    </AccessGate>
  );
}

function NotificationsBody() {
  const query = useNotificationSettings();
  const client = useQueryClient();
  const online = useIsOnline();
  const queue = useSaveQueue();
  const testRow = useRef<View>(null);
  const [testOpen, setTestOpen] = useState(false);
  // The values on screen are the server's latest answer only when no read is out and the last one did not fail.
  const refreshFailed = query.isError && query.data !== undefined;
  const switchesLocked = !online || query.isFetching || query.isError;

  /** Saves the two channel switches; the server forgets its WhatsApp answer when WhatsApp is switched, so it is asked again. */
  const saveChannel = (change: Partial<Channels>) =>
    queue(async () => {
      const current = readSettings(client);
      if (!current) throw new Error('The notification settings are not loaded yet.');
      storeSettings(client, await saveChannels(channelsBody(current.channels, change)));
      if (change.whatsapp_enabled !== undefined) refreshStatus(client);
    });

  const saveExit = (change: Partial<ExitPassChannels>) =>
    queue(async () => {
      const current = readSettings(client);
      if (!current) throw new Error('The notification settings are not loaded yet.');
      storeSettings(client, await saveExitPass(exitPassBody(current.exit_pass, change)));
    });

  const refresh = () => Promise.all([query.refetch(), client.invalidateQueries({ queryKey: whatsappKey() })]);

  return (
    <Frame testID="notifications-screen" title="Notifications" onRefresh={refresh}>
      <WhatsAppCard />

      <QueryBody query={query} title="the notification settings" rows={5}>
        {(settings) => (
          <>
            <Group footer="Channels you turn off disappear from everyone's notification choices.">
              <Section title="CHANNELS" variant="small">
                <Card testID="notif-channels">
                  <SwitchRow
                    testID="notif-email"
                    icon="mail"
                    title="Email"
                    subtitle="Portal mail server"
                    value={settings.channels.email_enabled}
                    disabled={switchesLocked}
                    onSave={(next) => saveChannel({ email_enabled: next })}
                  />
                  <SwitchRow
                    testID="notif-whatsapp"
                    icon="msg"
                    title="WhatsApp"
                    subtitle="Evolution gateway"
                    value={settings.channels.whatsapp_enabled}
                    disabled={switchesLocked}
                    onSave={(next) => saveChannel({ whatsapp_enabled: next })}
                  />
                  <SwitchRow testID="notif-sms" icon="phone" title="SMS" subtitle="No SMS gateway set up yet" value={false} disabled />
                </Card>
              </Section>
            </Group>

            <Group footer={refreshFailed ? SETTINGS_NOT_REFRESHED : undefined}>
              <Section title="EXIT PASS" variant="small">
                <Card testID="notif-exit-pass">
                  <SwitchRow
                    testID="exit-whatsapp"
                    icon="msg"
                    title="WhatsApp to HODs"
                    subtitle="When a pass needs approval"
                    value={settings.exit_pass.whatsapp_enabled}
                    disabled={switchesLocked}
                    onSave={(next) => saveExit({ whatsapp_enabled: next })}
                  />
                  <SwitchRow
                    testID="exit-email"
                    icon="mail"
                    title="Email to HODs"
                    subtitle="When a pass needs approval"
                    value={settings.exit_pass.email_enabled}
                    disabled={switchesLocked}
                    onSave={(next) => saveExit({ email_enabled: next })}
                  />
                </Card>
              </Section>
            </Group>
          </>
        )}
      </QueryBody>

      <Group>
        <Section title="TOOLS" variant="small">
          <Card testID="notif-tools">
            <Row
              ref={testRow}
              testID="notif-test-row"
              icon="msg"
              title="Send a test WhatsApp"
              subtitle="To a Maldives number"
              disabled={!online}
              onPress={() => setTestOpen(true)}
              accessibilityHint="Opens a sheet. A message is sent only when you tap Send."
            />
            <Row
              testID="notif-gateway-row"
              icon="gear"
              title="Gateway settings"
              subtitle="API key, base URL, instance"
              disabled={!online}
              onPress={() => go(GATEWAY_ROUTE)}
            />
          </Card>
        </Section>
      </Group>

      <TestMessageSheet visible={testOpen} opener={testRow} onClose={() => setTestOpen(false)} />
    </Frame>
  );
}
