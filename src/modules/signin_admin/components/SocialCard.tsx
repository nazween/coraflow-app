import React from 'react';
import { View } from 'react-native';

import { Card, Group, Pill, Row, SEPARATOR_INSET, Section, useTheme } from '@/ui';

import { providerName } from '../actions';
import type { SocialProvider, SocialState } from '../schemas';
import { ActionButton, type ControlProps } from './parts';

/**
 * The second line of a provider's row: the address the provider gave; or, when it gave none, a note; or, when nothing is
 * connected, the reason there is no Disconnect button (the Pill already says "Not connected").
 */
export function socialDetail(state: SocialState): string {
  if (!state.connected) return 'Nothing to disconnect';
  return state.email && state.email.trim() !== '' ? state.email : 'No address shared';
}

interface ProviderProps extends ControlProps {
  provider: SocialProvider;
  state: SocialState;
}

function ProviderBlock({ provider, state, ...controls }: ProviderProps) {
  const { space } = useTheme();
  const name = providerName(provider);

  return (
    <View testID={`signin-${provider}`}>
      <Row
        icon={provider}
        title={name}
        subtitle={socialDetail(state)}
        trailing={
          state.connected ? (
            <Pill testID={`signin-${provider}-pill`} tone="teal" icon="check-circle" label="Connected" />
          ) : (
            <Pill testID={`signin-${provider}-pill`} tone="grey" icon="slash" label="Not connected" />
          )
        }
      />
      {state.connected ? (
        // The button lines up with the title of the row above: the card's separators start at the same place.
        <View style={{ alignItems: 'flex-start', paddingStart: SEPARATOR_INSET, paddingEnd: space.lg, paddingBottom: space.md }}>
          <ActionButton
            testID={`signin-${provider}-disconnect`}
            action={{ kind: 'social-disconnect', provider }}
            label="Disconnect"
            accessibilityLabel={`Disconnect ${name}`}
            {...controls}
          />
        </View>
      ) : null}
    </View>
  );
}

export interface SocialCardProps extends ControlProps {
  google: SocialState;
  apple: SocialState;
}

/**
 * The Google and Apple card (SIGN-01, SIGN-06): for each provider a Pill (Connected or Not connected), the address it
 * gave, and Disconnect. Disconnect is there only while the provider is connected.
 */
export function SocialCard({ google, apple, ...controls }: SocialCardProps) {
  return (
    <Group testID="signin-social-group">
      <Section title="Google and Apple" variant="small">
        <Card testID="signin-social-card">
          <ProviderBlock provider="google" state={google} {...controls} />
          <ProviderBlock provider="apple" state={apple} {...controls} />
        </Card>
      </Section>
    </Group>
  );
}
