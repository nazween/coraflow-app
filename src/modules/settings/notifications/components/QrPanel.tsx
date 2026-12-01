import { Image } from 'expo-image';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

/**
 * A scanner reads a dark code on a light page in both colour schemes, so the plate behind the gateway's picture is white
 * even in dark mode (the same reason the gate pass QR card keeps its paper white).
 */
const QR_PLATE = '#FFFFFF';
/** From the mockup's ".wa-code": a 200 pt plate, 10 pt of padding, so the picture is 180 pt, with a 12 pt radius. */
const PLATE_SIZE = 200;
const PLATE_PADDING = 10;
const PLATE_RADIUS = 12;
/** The picture of an expired code is faded to a quarter (".wa-code.expired svg{opacity:.25}"). */
const EXPIRED_OPACITY = 0.25;
/** How far the panel travels while it opens. */
const RISE = 8;

export const QR_LABEL = 'QR code for linking the resort phone to WhatsApp';

export interface QrPanelProps {
  /** The gateway's picture, as a data URI. */
  image: string;
  /** The code is older than a minute: the picture is faded and the line under it says to refresh. */
  expired: boolean;
  testID?: string;
}

/**
 * The sand panel under the buttons of the WhatsApp card: the QR code the gateway made, and the words that tell the person
 * what to do with it. The code is a picture, not a button (the mockup's "tap to simulate a scan" does not exist in the app).
 * It opens with a short fade and a small rise (320 ms); under Reduce Motion it is simply there.
 */
export function QrPanel({ image, expired, testID = 'wa-qr-panel' }: QrPanelProps) {
  const { color, radius, space, reduceMotion } = useTheme();
  const entered = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    entered.value = reduceMotion ? 1 : withTiming(1, { duration: duration.morph, easing: easing.ease });
  }, [entered, reduceMotion]);

  const opening = useAnimatedStyle(() => ({
    opacity: entered.value,
    transform: [{ translateY: (1 - entered.value) * RISE }],
  }));

  return (
    <Animated.View
      testID={testID}
      style={[
        {
          marginTop: space.md + 2,
          padding: space.lg,
          borderRadius: radius.field,
          backgroundColor: color.sand,
          alignItems: 'center',
        },
        opening,
      ]}
    >
      <View
        testID="wa-qr-plate"
        accessible
        accessibilityRole="image"
        accessibilityLabel={expired ? `${QR_LABEL}, expired` : QR_LABEL}
        style={{
          width: PLATE_SIZE,
          height: PLATE_SIZE,
          padding: PLATE_PADDING,
          borderRadius: PLATE_RADIUS,
          backgroundColor: QR_PLATE,
          borderWidth: 1,
          borderColor: color.sep,
        }}
      >
        <Image
          testID="wa-qr-image"
          source={{ uri: image }}
          contentFit="contain"
          accessible={false}
          style={{ width: PLATE_SIZE - 2 * PLATE_PADDING - 2, height: PLATE_SIZE - 2 * PLATE_PADDING - 2, opacity: expired ? EXPIRED_OPACITY : 1 }}
        />
      </View>
      <Text role="callout" tone="lagoon" style={{ marginTop: space.md }}>
        Scan with the resort phone
      </Text>
      <Text role="subhead" style={{ textAlign: 'center' }}>
        WhatsApp → Linked devices → Link a device
      </Text>
      <Text role="caption" tone="muted" style={{ textAlign: 'center', marginTop: space.xs }}>
        QR codes expire quickly. Refresh if this one stops working.
      </Text>
    </Animated.View>
  );
}
