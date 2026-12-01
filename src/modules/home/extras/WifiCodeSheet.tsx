import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { isApiError } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { MASKED_CODE, WIFI_CODE_STARTS_HIDDEN, copyText, spokenCode, useWifi } from '@/modules/wifi';
import { COPIED_MS, NETWORK_NAME } from '@/modules/wifi/constants';
import {
  Button,
  ErrorState,
  ForbiddenState,
  LinkButton,
  Sheet,
  Skeleton,
  Text,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

export const WIFI_SHEET_TITLE = 'Your WiFi code';
export const NO_CODE_TITLE = 'No personal code yet';
export const SEE_DEVICES_LABEL = 'See your devices or reset the code in WiFi access';
export const CREATE_IN_WIFI_LABEL = 'Make your code in WiFi access';
export const CODE_NOTE = 'Type it as one word · valid until you reset it';

export interface WifiCodeSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Opens the WiFi access screen (`/m/wifi`). The sheet is closed by the caller. */
  onOpenWifi: () => void;
}

/**
 * The WiFi code, from the "WiFi code" tile (wave A plan D14, owner decision (b)): a sheet with the code in its parts, hidden as
 * ten dots each time it opens, with a Show / Hide button (icon and word) and Copy, which works while the code is hidden. A link goes
 * on to the WiFi access screen for the devices and the reset.
 *
 * The code is read through the WiFi module's own hook, so it is fetched, kept for the offline case and wiped by that module's rules.
 * Nothing here copies it into a cache, a store or a log: it is held for the render and handed to Copy.
 */
export function WifiCodeSheet({ visible, onClose, onOpenWifi }: WifiCodeSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={WIFI_SHEET_TITLE} subtitle={`Network “${NETWORK_NAME}”`} detents={['fit']}>
      <WifiSheetBody onOpenWifi={onOpenWifi} />
    </Sheet>
  );
}

/**
 * What is inside the sheet. It lives only while the sheet is open (the sheet's host draws it), so the WiFi read starts when the
 * sheet opens and the code is hidden again each time it does.
 */
function WifiSheetBody({ onOpenWifi }: { onOpenWifi: () => void }) {
  const { space } = useTheme();
  const wifi = useWifi();
  const { state, codeView: view, query } = wifi;

  const [hidden, setHidden] = useState(WIFI_CODE_STARTS_HIDDEN);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = useCallback(async () => {
    if (!view) return;
    const result = await copyText(view.code);
    if (result === 'copied') {
      void haptic('success');
      toast({ message: 'Code copied', tone: 'success' });
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
    } else if (result === 'failed') {
      toast({ message: "Couldn't copy the code. Try again.", tone: 'danger' });
    }
  }, [view]);

  // --- No answer yet ----------------------------------------------------------------------------------------------

  if (!view && !state) {
    if (isApiError(query.error) && (query.error.isForbidden() || query.error.isNotFound())) {
      return (
        <Pad>
          <ForbiddenState testID="home-wifi-forbidden" />
        </Pad>
      );
    }
    if (query.isError || query.fetchStatus === 'paused') {
      return (
        <Pad>
          <ErrorState
            testID="home-wifi-error"
            title="Couldn't load your code"
            error={query.isError ? (query.error as ErrorLike) : { code: 'network', status: 0 }}
            onRetry={() => void wifi.refresh()}
            retrying={query.isFetching}
          />
        </Pad>
      );
    }
    return (
      <Pad>
        <View
          testID="home-wifi-loading"
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Loading"
          accessibilityState={{ busy: true }}
          style={{ alignItems: 'center', gap: space.md }}
        >
          <Skeleton width={220} height={40} />
          <Skeleton width={150} height={12} />
          <Skeleton height={54} radius={27} style={{ alignSelf: 'stretch' }} />
        </View>
      </Pad>
    );
  }

  // --- No code ----------------------------------------------------------------------------------------------------

  if (!view) {
    const making = state?.status === 'pending_sync';
    return (
      <Pad>
        <View testID="home-wifi-none" style={{ alignItems: 'center', gap: space.sm }}>
          <Text role="title2" tone="lagoon" style={{ textAlign: 'center' }}>
            {NO_CODE_TITLE}
          </Text>
          <Text role="subhead" tone="muted" style={{ textAlign: 'center' }}>
            {making ? 'Your first code is being set up. It can take a minute.' : 'Your WiFi login is still your staff ID.'}
          </Text>
          <LinkButton testID="home-wifi-more" label={CREATE_IN_WIFI_LABEL} accessibilityRole="link" onPress={onOpenWifi} />
        </View>
      </Pad>
    );
  }

  // --- The code ---------------------------------------------------------------------------------------------------

  const limit = state?.deviceLimit ?? 0;
  const note = limit > 0 ? `${CODE_NOTE}\nWorks on up to ${limit} ${limit === 1 ? 'device' : 'devices'}` : CODE_NOTE;

  return (
    <Pad>
      <View style={{ alignItems: 'center', gap: space.sm }}>
        <View
          testID="home-wifi-code"
          accessible
          accessibilityRole="text"
          accessibilityLabel={hidden ? 'Code hidden' : spokenCode(view.parts)}
          style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: space.sm }}
        >
          {hidden ? (
            <Text role="numeralL" tone="lagoon" importantForAccessibility="no">
              {MASKED_CODE}
            </Text>
          ) : (
            view.parts.map((part, index) => (
              <Text key={`${index}-${part}`} role="numeralL" tone="lagoon" tabular importantForAccessibility="no">
                {part}
              </Text>
            ))
          )}
        </View>
        <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
          {note}
        </Text>
        {view.source === 'saved' && view.asOf !== null ? (
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {`Your code as saved at ${formatTime(view.asOf)}`}
          </Text>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.lg }}>
        <Button
          testID="home-wifi-copy"
          label={copied ? 'Copied' : 'Copy code'}
          icon={copied ? 'check' : 'copy'}
          onPress={() => void copy()}
          style={{ flexGrow: 1, flexBasis: 150 }}
        />
        <Button
          testID="home-wifi-toggle"
          label={hidden ? 'Show' : 'Hide'}
          icon={hidden ? 'eye' : 'eye-off'}
          variant="secondary"
          accessibilityLabel={hidden ? 'Show code' : 'Hide code'}
          onPress={() => setHidden((current) => !current)}
        />
      </View>

      <View style={{ alignItems: 'center', marginTop: space.sm }}>
        <LinkButton testID="home-wifi-more" label={SEE_DEVICES_LABEL} accessibilityRole="link" onPress={onOpenWifi} />
      </View>
    </Pad>
  );
}

function Pad({ children }: { children: React.ReactNode }) {
  const { space } = useTheme();
  return <View style={{ paddingHorizontal: space.gutter, paddingTop: space.sm, paddingBottom: space.xl }}>{children}</View>;
}
