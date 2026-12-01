import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { EmptyState, Glass, GlassButton, LinkButton, Spinner, Text, haptic, useTheme } from '@/ui';
import { TOAST_INK } from '@/ui/theme';

import { useScreenFocus } from './useScreenFocus';

/** The same code is reported once, and again only after it has been out of sight for this long. */
export const SCAN_DEBOUNCE_MS = 2000;
/** The side of the square the person aims at. */
const FRAME = 240;
const FRAME_CORNER = 36;
const FRAME_STROKE = 4;

const corners = [
  ['top', 'left'],
  ['top', 'right'],
  ['bottom', 'left'],
  ['bottom', 'right'],
] as const;

export const CAMERA_PURPOSE = 'CoraFlow uses the camera only to read QR codes. Nothing is recorded or saved.';

export interface QrScannerProps {
  /** A code was read. Each code is reported once (see `debounceMs`). */
  onCode: (value: string) => void;
  /** The person chose to type the number: show the screen's own field. It is offered in every state, even while scanning. */
  onManualEntry: () => void;
  /** False takes the camera down (a sheet is open above, the form is sending). Default true. */
  active?: boolean;
  /** Said before the camera is asked for. Default: what the camera is used for. */
  purpose?: string;
  /** The line under the frame while scanning. Default "Point the camera at the QR code." */
  hint?: string;
  /** How long a code must be out of sight before it can be reported again. Default 2000. */
  debounceMs?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Reads QR codes with the phone's camera (expo-camera). It asks first, in words: a screen that explains what the camera
 * is for and a button that shows the system question. When the answer is no, it says so and offers "Open Settings" and
 * "Type the number instead". While scanning it has a torch button and the same "Type the number instead" link. When the
 * person comes back from Settings the permission is read again, so the camera starts as soon as access is given.
 *
 *  - Each code is reported once through `onCode`: the same text seen again within 2 s of its last sighting is ignored, so a
 *    code held in front of the camera does not fire again and again.
 *  - The camera is taken down when the screen loses focus (another screen on top, the tab changed) and when `active`
 *    is false, so it never runs behind another screen; the torch goes off with it.
 *  - Only QR codes are looked for (`barcodeTypes: ['qr']`).
 */
export function QrScanner({
  onCode,
  onManualEntry,
  active = true,
  purpose = CAMERA_PURPOSE,
  hint = 'Point the camera at the QR code.',
  debounceMs = SCAN_DEBOUNCE_MS,
  style,
  testID = 'qr-scanner',
}: QrScannerProps) {
  const { color, space } = useTheme();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const focused = useScreenFocus();
  const live = focused && active;
  const [torch, setTorch] = useState(false);
  const seen = useRef(new Map<string, number>());
  const latest = useRef({ onCode, debounceMs });
  useEffect(() => {
    latest.current = { onCode, debounceMs };
  });

  // expo-camera reads the permission once, on mount. A person sent to Settings comes back to the same screen (Android does
  // not restart the app when a permission is granted there), so ask again each time the app is active again, until the
  // answer is yes; the camera then starts at once.
  const granted = permission?.granted === true;
  useEffect(() => {
    if (granted) return;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void getPermission();
    });
    return () => subscription.remove();
  }, [granted, getPermission]);

  // The camera is gone, so the torch is off; the next time it comes back it starts dark. (State adjusted while rendering,
  // React's way to reset state when a value changes.)
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    if (!live) setTorch(false);
  }

  const onScanned = useCallback((result: { data?: string }) => {
    const value = typeof result.data === 'string' ? result.data.trim() : '';
    if (value === '') return;
    const { onCode: report, debounceMs: wait } = latest.current;
    const now = Date.now();
    const last = seen.current.get(value);
    // Every sighting renews the window, so a code that stays in view is reported once.
    seen.current.set(value, now);
    for (const [other, at] of seen.current) if (now - at > wait * 5) seen.current.delete(other);
    if (last !== undefined && now - last < wait) return;
    haptic('success');
    report(value);
  }, []);

  const manual = (
    <LinkButton testID={`${testID}-manual`} label="Type the number instead" onPress={onManualEntry} style={{ alignSelf: 'center' }} />
  );
  // The aiming frame is drawn over the camera picture, so it is white in both colour schemes (the toast's ink).
  const corner = (top: boolean, left: boolean): ViewStyle => ({
    position: 'absolute',
    width: FRAME_CORNER,
    height: FRAME_CORNER,
    borderColor: TOAST_INK,
    ...(top ? { top: 0, borderTopWidth: FRAME_STROKE } : { bottom: 0, borderBottomWidth: FRAME_STROKE }),
    ...(left ? { left: 0, borderLeftWidth: FRAME_STROKE } : { right: 0, borderRightWidth: FRAME_STROKE }),
    ...(top && left
      ? { borderTopLeftRadius: space.md }
      : top
        ? { borderTopRightRadius: space.md }
        : left
          ? { borderBottomLeftRadius: space.md }
          : { borderBottomRightRadius: space.md }),
  });
  const center = { flex: 1, justifyContent: 'center', padding: space.gutter, gap: space.sm } as const;

  if (!permission) {
    return (
      <View testID={testID} style={[center, { alignItems: 'center' }, style]} accessibilityState={{ busy: true }}>
        <Spinner size={24} color={color.muted} />
      </View>
    );
  }

  if (!permission.granted) {
    const asked = permission.status !== 'undetermined';
    return (
      <View testID={testID} style={[center, style]}>
        {asked ? (
          <EmptyState
            testID={`${testID}-denied`}
            icon="camera"
            tone="fill"
            title="Camera access is off"
            message="Turn it on in Settings to scan a code, or type the number instead."
            action={{ label: 'Open Settings', onPress: () => void Linking.openSettings() }}
          />
        ) : (
          <EmptyState
            testID={`${testID}-ask`}
            icon="camera"
            tone="fill"
            title="Scan with the camera"
            message={purpose}
            action={{ label: 'Allow camera', onPress: () => void requestPermission() }}
          />
        )}
        {manual}
      </View>
    );
  }

  return (
    <View testID={testID} style={[{ flex: 1, backgroundColor: color.fill, overflow: 'hidden' }, style]}>
      {live ? (
        <CameraView
          testID={`${testID}-camera`}
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={onScanned}
        />
      ) : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <View style={{ width: FRAME, height: FRAME }}>
          {corners.map(([top, left]) => (
            <View key={`${top}-${left}`} testID={`${testID}-corner`} style={corner(top === 'top', left === 'left')} />
          ))}
        </View>
      </View>
      <View style={{ position: 'absolute', left: space.gutter, right: space.gutter, bottom: space.xxl, alignItems: 'center', gap: space.sm }}>
        <Glass variant="soft" radius={space.lg + 2} contentStyle={{ paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <Text role="subhead" style={{ textAlign: 'center' }}>
            {hint}
          </Text>
        </Glass>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <GlassButton
            testID={`${testID}-torch`}
            icon="sun"
            accessibilityLabel={torch ? 'Turn the torch off' : 'Turn the torch on'}
            accessibilityState={{ selected: torch }}
            onPress={() => setTorch((on) => !on)}
          />
          <Glass variant="soft" radius={space.lg + 2}>
            {manual}
          </Glass>
        </View>
      </View>
    </View>
  );
}
