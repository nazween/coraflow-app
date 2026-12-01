import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';

import { Banner, Button, errorSentence, haptic, useTheme, type ErrorLike } from '@/ui';

import { testConnection } from '../api';
import { TRY_AGAIN_IN_A_MINUTE, isRateLimited } from '../hooks';
import type { TestService } from '../sources';

type Outcome = { kind: 'ok' | 'failed' | 'limited'; message: string };

export interface TestButtonProps {
  service: TestService;
  /** Default "Test connection". */
  label?: string;
  /** Offline, or a save in progress. */
  disabled?: boolean;
  testID?: string;
}

/**
 * "Test connection": one real request with the key that is stored. While it runs the button shows its spinner; then a
 * result banner shows the server's sentence and it is announced to screen readers. A refused key is a failed result, not
 * an error; a 429 says "Try again in a minute". The banner is cleared when the button is pressed again.
 */
export function TestButton({ service, label = 'Test connection', disabled = false, testID = 'test-button' }: TestButtonProps) {
  const { space } = useTheme();
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const finish = (next: Outcome) => {
    if (!mounted.current) return;
    setOutcome(next);
    setRunning(false);
    // Android reads the banner itself (a live region); iOS has no live regions, so the sentence is announced there.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(next.message);
  };

  const press = async () => {
    if (running) return;
    setRunning(true);
    setOutcome(null);
    try {
      const result = await testConnection(service);
      const message = result.message.trim() !== '' ? result.message : result.ok ? 'The connection works.' : 'The connection did not work.';
      if (result.ok) haptic('success');
      finish({ kind: result.ok ? 'ok' : 'failed', message });
    } catch (error) {
      if (isRateLimited(error)) {
        finish({ kind: 'limited', message: TRY_AGAIN_IN_A_MINUTE });
      } else {
        finish({ kind: 'failed', message: errorSentence((error ?? null) as ErrorLike | null) });
      }
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <Button
        testID={testID}
        variant="secondary"
        label={label}
        icon="refresh"
        loading={running}
        loadingLabel="Testing…"
        disabled={disabled}
        onPress={press}
        block
      />
      {outcome ? (
        <Banner
          testID={`${testID}-result`}
          tone={outcome.kind === 'ok' ? 'ok' : outcome.kind === 'limited' ? 'warn' : 'danger'}
          title={outcome.message}
        />
      ) : null}
    </View>
  );
}
