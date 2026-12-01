import React from 'react';
import { View } from 'react-native';

import { LinkButton, Segmented, Skeleton, Text, errorSentence, useTheme, type ErrorLike } from '@/ui';

import type { Channel } from '../schemas';
import { CHANNEL_CAPTIONS, CHANNEL_OPTIONS } from './format';

export interface ChannelControlProps {
  /** The choice the profile holds (or the one just made, while a save is out). */
  value: Channel | undefined;
  /** `loading` shows the skeleton with the row's footprint, `error` a sentence with "Try again", `ready` the control. */
  status: 'loading' | 'error' | 'ready';
  error?: ErrorLike | null;
  /** Offline, or a save is out: the choice stays readable and cannot be changed. */
  disabled?: boolean;
  onChange: (next: Channel) => void;
  onRetry?: () => void;
  testID?: string;
}

/**
 * "Notification channel" (PROF-06): two choices, WhatsApp and Off (decision D9). The mockup shows three segments (App, WhatsApp,
 * Email); the server keeps two values, "App" would still send WhatsApp and there is no e-mail channel, so there are two. The
 * line under the control says what the choice does: Off stops WhatsApp messages only, app notifications continue.
 *
 * One row of a card, shared by the Me tab and the full profile. It is not pressable as a whole: the segments are the controls.
 */
export function ChannelControl({ value, status, error, disabled = false, onChange, onRetry, testID = 'channel-control' }: ChannelControlProps) {
  const { space } = useTheme();

  const frame = { paddingStart: space.lg, paddingEnd: 14, paddingTop: 12, paddingBottom: 14, gap: space.sm } as const;

  const heading = (
    <View style={{ gap: 2 }}>
      <Text role="callout">Notification channel</Text>
      <Text role="caption" tone="muted">
        Approvals, reminders and replies
      </Text>
    </View>
  );

  if (status === 'loading') {
    return (
      <View
        testID={`${testID}-loading`}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Loading your notification channel"
        accessibilityState={{ busy: true }}
        style={frame}
      >
        {heading}
        <Skeleton height={44} radius={14} />
        <Skeleton width="70%" height={13} />
      </View>
    );
  }

  if (status === 'error') {
    return (
      <View testID={`${testID}-error`} style={frame}>
        {heading}
        <Text role="subhead" tone="muted">
          {errorSentence(error ?? null)}
        </Text>
        {onRetry ? <LinkButton label="Try again" onPress={onRetry} style={{ alignSelf: 'flex-start', marginStart: -12 }} /> : null}
      </View>
    );
  }

  const selected: Channel = value ?? 'whatsapp';
  return (
    <View testID={testID} style={frame}>
      {heading}
      <Segmented
        testID={`${testID}-segments`}
        options={CHANNEL_OPTIONS}
        value={selected}
        onChange={(next) => onChange(next as Channel)}
        accessibilityLabel="Notification channel"
        disabled={disabled}
      />
      <Text role="caption" tone="muted" testID={`${testID}-caption`} accessibilityLiveRegion="polite">
        {CHANNEL_CAPTIONS[selected]}
      </Text>
    </View>
  );
}
