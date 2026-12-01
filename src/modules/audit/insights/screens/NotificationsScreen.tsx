/**
 * Notification preferences. Every audit user can change them, including a viewer. A switch saves as it flips, and
 * every save sends all four flags: a flag left out is stored as off. The flags apply to every audit user.
 */
import React, { useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { useApiQuery } from '@/lib/query';
import { Card, ForbiddenState, Group, Pill, Row, Switch, Text, errorSentence, toast, type ErrorLike } from '@/ui';

import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import { fetchSettings, saveNotificationPrefs } from '../api';
import { InsightFrame, LoadBlock } from '../components/Parts';
import { OFFLINE, useInsightAccess, useKeptKey, useOnlineWrite, useRefreshSettings } from '../hooks';
import { SETTINGS_ROUTE } from '../routes';
import { NOTIFICATION_PREFS, fieldMessage, notificationPayload, notificationPrefs, type NotificationName, type SettingsMap } from '../schemas';

function Prefs({ map }: { map: SettingsMap }) {
  const refresh = useRefreshSettings();
  const onlineWrite = useOnlineWrite();
  const { keyFor, forget } = useKeptKey();
  const serverKey = JSON.stringify(notificationPrefs(map));
  const [seenKey, setSeenKey] = useState(serverKey);
  const [prefs, setPrefs] = useState<Record<NotificationName, boolean>>(() => notificationPrefs(map));
  const [saved, setSaved] = useState<NotificationName | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (seenKey !== serverKey) {
    setSeenKey(serverKey);
    setPrefs(JSON.parse(serverKey) as Record<NotificationName, boolean>);
  }

  const flip = async (name: NotificationName, next: boolean) => {
    if (busy) return;
    const previous = prefs;
    const updated = { ...previous, [name]: next };
    setPrefs(updated);
    setSaved(null);
    setProblem(null);
    setBusy(true);
    const payload = notificationPayload(updated);
    try {
      const result = await onlineWrite(() => saveNotificationPrefs(updated, keyFor(payload)));
      if (result === OFFLINE) {
        setPrefs(previous);
        return;
      }
      forget(payload);
      await refresh();
      setSaved(name);
      const label = NOTIFICATION_PREFS.find((pref) => pref.name === name)?.label;
      AccessibilityInfo.announceForAccessibility(label ? `${label}, saved` : 'Saved');
    } catch (error) {
      setPrefs(previous);
      const message = fieldMessage(error, NOTIFICATION_PREFS.flatMap((pref) => [pref.name, pref.setting]));
      if (message) setProblem(message);
      else toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group testID="audit-notifications-form" footer="These preferences apply to every audit user.">
      <Card>
        {NOTIFICATION_PREFS.map((pref) => (
          <Row
            key={pref.name}
            title={pref.label}
            chevron={false}
            accessibilityLabel={pref.label}
            trailing={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {saved === pref.name ? <Pill label="Saved" icon="check" tone="teal" /> : null}
                <Switch testID={`audit-notif-${pref.name}`} accessibilityLabel={pref.label} value={prefs[pref.name]} disabled={busy} onChange={(value) => void flip(pref.name, value)} />
              </View>
            }
          />
        ))}
      </Card>
      {problem ? <Text tone="danger" accessibilityRole="alert">{problem}</Text> : null}
    </Group>
  );
}

function NotificationsBody() {
  const goBack = useGoBack(SETTINGS_ROUTE);
  const settings = useApiQuery(auditKeys.settings('notifications'), ({ signal }) => fetchSettings(signal));
  return (
    <InsightFrame title="Notification preferences" testID="audit-notifications" onBack={goBack} onRefresh={() => settings.refetch()} refreshing={settings.isRefetching}>
      <LoadBlock query={settings} title="Couldn't load notification preferences" testID="audit-notifications-load">
        {(map) => <Prefs map={map} />}
      </LoadBlock>
    </InsightFrame>
  );
}

export function NotificationsScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(SETTINGS_ROUTE);
  if (!access.access) {
    return (
      <InsightFrame title="Notification preferences" onBack={goBack} testID="audit-notifications">
        <Group>
          <ForbiddenState testID="audit-notifications-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <NotificationsBody />;
}
