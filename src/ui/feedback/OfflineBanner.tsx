import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { Icon } from '@/ui/Icon';
import { duration, useTheme } from '@/ui/theme';

import { Banner } from './Banner';

/**
 * Where the phone stands with the server:
 *  - "online": nothing to say (the banner renders nothing unless changes are still waiting).
 *  - "offline": no connection; the app shows what it saved and keeps new changes to send later.
 *  - "syncing": the connection is back and the waiting changes are being sent.
 *  - "synced": the last waiting change went through; shown briefly by the caller.
 */
export type ConnectionStatus = 'online' | 'offline' | 'syncing' | 'synced';

export interface OfflineBannerProps {
  status: ConnectionStatus;
  /** Changes made offline that have not reached the server yet (the outbox's pending count). */
  pendingCount?: number;
  /** When the data on screen was last saved, as shown to the person ("09:12"). */
  asOf?: string;
  /** Makes the banner a button that tries to reconnect ("Tap to try again"). */
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const changes = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`;

/** The sentence each state shows. Exported so the shell and the tests read the same words. */
export function offlineCopy(status: ConnectionStatus, pendingCount: number, asOf?: string, canRetry = false) {
  const pending = Math.max(0, Math.floor(pendingCount));
  switch (status) {
    case 'offline':
      return {
        title: pending > 0 ? `Offline · ${changes(pending)} waiting` : asOf ? `Offline · saved ${asOf}` : 'Offline',
        message:
          pending > 0
            ? "They will send when you're back online."
            : canRetry
              ? 'Tap to try again'
              : 'You can still read what is saved.',
      };
    case 'syncing':
      return { title: pending > 0 ? `Sending ${changes(pending)}` : 'Syncing', message: 'Keep CoraFlow open for a moment.' };
    case 'synced':
      return { title: 'Back online', message: 'Everything has been sent.' };
    default:
      return { title: '', message: '' };
  }
}

/**
 * The one global banner for connection state, with the number of changes still waiting to send. It is the first
 * thing under the screen title on every tab. It folds in and out with a fade (Reduce Motion keeps the fade), and is a
 * button that retries when `onRetry` is given. Plain props only: the shell reads the connection and the outbox.
 */
export function OfflineBanner({ status, pendingCount = 0, asOf, onRetry, style, testID = 'offline-banner' }: OfflineBannerProps) {
  const theme = useTheme();
  // Online with changes still waiting is the same thing as sending them.
  const effective: ConnectionStatus = status === 'online' && pendingCount > 0 ? 'syncing' : status;
  if (effective === 'online') return null;

  const { title, message } = offlineCopy(effective, pendingCount, asOf, onRetry !== undefined);
  const entering = FadeIn.duration(duration.standard).reduceMotion(ReduceMotion.Never);
  const exiting = FadeOut.duration(duration.fade).reduceMotion(ReduceMotion.Never);

  return (
    <Animated.View entering={entering} exiting={exiting} testID={`${testID}-wrap`}>
      <Banner
        testID={testID}
        tone={effective === 'synced' ? 'ok' : 'warn'}
        title={title}
        message={message}
        icon={effective === 'synced' ? 'cloud-check' : 'cloud-off'}
        busy={effective === 'syncing'}
        onPress={effective === 'offline' ? onRetry : undefined}
        accessibilityHint={effective === 'offline' && onRetry ? 'Tries to reconnect' : undefined}
        trailing={
          effective === 'offline' && onRetry ? <Icon name="refresh" size={20} color={theme.color.skyInk} /> : undefined
        }
        style={style}
      />
    </Animated.View>
  );
}
