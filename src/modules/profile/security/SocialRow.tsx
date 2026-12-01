import React from 'react';

import { Button, Row } from '@/ui';

import type { SocialProvider } from './api';
import { GOOGLE_WEBSITE } from './copy';

const NAMES: Record<SocialProvider, string> = { google: 'Google', apple: 'Apple' };

export interface SocialRowProps {
  provider: SocialProvider;
  connected: boolean;
  /** The address of the connected account (the person's own), or null. */
  email: string | null;
  /**
   * Google only: the server lets the app connect it. Without it a person who has not connected Google is told to do it on the
   * website, and the row has no button. Disconnecting is always possible.
   */
  canConnectHere?: boolean;
  /** This row's own write is running: its button shows the spinner. */
  busy: boolean;
  /** Another write is running: the button waits. */
  disabled: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}

/**
 * One connected sign-in account (PROF-12, PROF-13): "Google" or "Apple", what the server says about it in words, and the one
 * button that fits: "Connect", or "Disconnect" (which the screen confirms). The state is in the subtitle as text, so it is never
 * carried by a colour or a button alone.
 */
export function SocialRow({ provider, connected, email, canConnectHere = true, busy, disabled, onConnect, onDisconnect }: SocialRowProps) {
  const name = NAMES[provider];
  const subtitle = connected
    ? email
      ? `Connected as ${email}`
      : 'Connected'
    : canConnectHere
      ? 'Not connected'
      : GOOGLE_WEBSITE;

  const button =
    connected || canConnectHere ? (
      <Button
        testID={`security-${provider}-${connected ? 'disconnect' : 'connect'}`}
        label={connected ? 'Disconnect' : 'Connect'}
        accessibilityLabel={connected ? `Disconnect ${name}` : `Connect ${name}`}
        variant="secondary"
        size="sm"
        loading={busy}
        disabled={disabled && !busy}
        onPress={connected ? onDisconnect : onConnect}
      />
    ) : undefined;

  return (
    <Row
      testID={`security-${provider}`}
      icon={provider}
      title={name}
      subtitle={subtitle}
      trailing={button}
      chevron={false}
    />
  );
}
