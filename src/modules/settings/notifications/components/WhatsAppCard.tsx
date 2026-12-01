import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';

import { Button, Card, Group, IconCircle, Pill, Text, useTheme } from '@/ui';

import { useWhatsAppCard } from '../hooks';
import { waControls, waMessage, waPill } from '../waState';

import { QrPanel } from './QrPanel';

/** The mockup's two buttons are 48 pt tall with a 15 pt label (".wa-btns .btn"); the kit's small button is 44. */
const BUTTON_MIN_HEIGHT = 48;
/** Both buttons share the row equally, and keep the capsule shape at the taller height. */
const BUTTON_STYLE = { flex: 1, minHeight: BUTTON_MIN_HEIGHT, borderRadius: BUTTON_MIN_HEIGHT / 2 } as const;
/** The gap between the two buttons, and the space above the status line. */
const BUTTON_GAP = 10;

/**
 * The WhatsApp connection card, the one bold element of the Notifications screen (mockup phone 10, view C): what the resort
 * phone's WhatsApp is doing, in an icon and a word, with "Check status" and "Show QR code". The QR panel opens under the
 * buttons while a code is shown, and the status line under it is a polite live region.
 *
 * All behaviour is in `useWhatsAppCard` and `waState.ts`; this draws what they say. Without a connection both buttons are
 * disabled. The card reads the cached state when it opens and sends `fresh=1` only from "Check status" and from the 5-second
 * poll that runs while a code is on screen.
 */
export function WhatsAppCard() {
  const { state, online, check, pair } = useWhatsAppCard();
  const { space } = useTheme();
  const pill = waPill(state);
  const controls = waControls(state, online);
  const message = waMessage(state);

  // iOS has no live regions: the line is announced politely by hand when it changes (not when the card first appears).
  const spoken = useRef(message);
  useEffect(() => {
    if (spoken.current === message) return;
    spoken.current = message;
    if (Platform.OS === 'ios') {
      try {
        AccessibilityInfo.announceForAccessibility(message);
      } catch {
        // A screen reader that cannot be reached is not a failure of the card.
      }
    }
  }, [message]);

  return (
    <Group testID="wa-group">
      <Card padded testID="wa-card">
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
          <IconCircle icon="msg" tone={state.kind === 'connected' ? 'teal' : 'fill'} testID="wa-icon" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text role="body" accessibilityRole="header">
              WhatsApp connection
            </Text>
            <Pill
              testID="wa-pill"
              label={pill.label}
              icon={pill.icon}
              tone={pill.tone}
              accessibilityLabel={`WhatsApp status: ${pill.label}`}
              style={{ alignSelf: 'flex-start', marginTop: space.sm - 2 }}
            />
          </View>
        </View>

        <Text role="subhead" light style={{ marginTop: space.md - 2, marginBottom: space.md + 2 }}>
          The resort phone that sends approvals and alerts. Reconnect it here without touching the gateway settings.
        </Text>

        <View style={{ flexDirection: 'row', gap: BUTTON_GAP }}>
          <Button
            testID="wa-check"
            label="Check status"
            variant="secondary"
            size="sm"
            loading={controls.checkBusy}
            disabled={controls.checkDisabled && !controls.checkBusy}
            onPress={check}
            style={BUTTON_STYLE}
          />
          <Button
            testID="wa-qr-button"
            label={controls.qrLabel}
            variant="primary"
            size="sm"
            loading={controls.qrBusy}
            loadingLabel={controls.qrLabel}
            disabled={controls.qrDisabled && !controls.qrBusy}
            onPress={pair}
            style={BUTTON_STYLE}
          />
        </View>

        {state.panelOpen && state.qr !== null ? <QrPanel image={state.qr} expired={state.expired} /> : null}

        <Text
          testID="wa-message"
          role="caption"
          tone="muted"
          accessibilityRole="text"
          accessibilityLiveRegion="polite"
          style={{ marginTop: space.md }}
        >
          {message}
        </Text>
      </Card>
    </Group>
  );
}
