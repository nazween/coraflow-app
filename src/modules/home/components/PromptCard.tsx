import React from 'react';
import { View } from 'react-native';

import { Button, Card, Group, IconCircle, Text, useTheme, type IconName } from '@/ui';

import type { SigninPromptMethod } from '../types';

export const PROMPT_TITLE = 'Sign in faster';
export const SET_UP_LABEL = 'Set up';
export const NOT_NOW_LABEL = 'Not now';

const COPY: Record<SigninPromptMethod, { icon: IconName; message: string; setUp: string }> = {
  pin: { icon: 'dialpad', message: 'Set a PIN and skip typing your password each time you open CoraFlow.', setUp: 'Set up a PIN' },
  passkey: { icon: 'key', message: 'Add a passkey and sign in with your face or fingerprint instead of a password.', setUp: 'Set up a passkey' },
};

export interface PromptCardProps {
  /** Which way to sign in the card suggests. */
  method: SigninPromptMethod;
  onSetUp: (method: SigninPromptMethod) => void;
  onNotNow: (method: SigninPromptMethod) => void;
}

/**
 * The "Sign in faster" card (AUTH-10, AUTH-18): shown when the server's `me.signin.prompt` is "pin" or "passkey". "Set up"
 * opens the security screen on that method; "Not now" tells the server and the card leaves at once.
 */
export function PromptCard({ method, onSetUp, onNotNow }: PromptCardProps) {
  const { space } = useTheme();
  const copy = COPY[method];

  return (
    <Group testID="home-prompt">
      <Card padded>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
          <IconCircle icon={copy.icon} tone="sky" />
          <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
            <Text role="callout" accessibilityRole="header">
              {PROMPT_TITLE}
            </Text>
            <Text role="caption" tone="muted">
              {copy.message}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md }}>
          <Button
            testID="prompt-set-up"
            variant="primary"
            size="sm"
            label={SET_UP_LABEL}
            accessibilityLabel={copy.setUp}
            onPress={() => onSetUp(method)}
          />
          <Button testID="prompt-not-now" variant="secondary" size="sm" label={NOT_NOW_LABEL} onPress={() => onNotNow(method)} />
        </View>
      </Card>
    </Group>
  );
}
