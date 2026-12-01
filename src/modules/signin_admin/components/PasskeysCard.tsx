import React from 'react';

import { formatDate } from '@/lib/format';
import { Card, Group, Pill, Row, Section, useTheme } from '@/ui';

import type { PasskeyRow } from '../schemas';
import { ActionBar, ActionButton, Reason, type ControlProps } from './parts';

/** "No passkeys", "1 passkey", "2 passkeys". */
export function passkeyCountLabel(count: number): string {
  if (count === 0) return 'No passkeys';
  return `${count} ${count === 1 ? 'passkey' : 'passkeys'}`;
}

/** "Added 1 Oct 2026 · Last used 12 Nov 2026", or "Never used" when it has not been used yet. */
export function passkeyDetail(passkey: PasskeyRow): string {
  const added = passkey.added_at ? formatDate(passkey.added_at) : '';
  const used = passkey.last_used_at ? formatDate(passkey.last_used_at) : '';
  const parts = [added ? `Added ${added}` : '', used ? `Last used ${used}` : 'Never used'];
  return parts.filter((part) => part !== '').join(' · ');
}

export interface PasskeysCardProps extends ControlProps {
  passkeys: PasskeyRow[];
  canUsePasskey: boolean;
}

/**
 * The passkeys card (SIGN-01, SIGN-04, SIGN-05): a Pill for the state, one row per passkey with its label, when it was
 * added and last used, a Remove button on each row, and Remove all passkeys. The buttons are hidden, with a one-line
 * reason, for the shared account that cannot hold a passkey; with no passkey there is nothing to remove.
 */
export function PasskeysCard({ passkeys, canUsePasskey, ...controls }: PasskeysCardProps) {
  const { space } = useTheme();
  const has = passkeys.length > 0;

  return (
    <Group testID="signin-passkeys-group">
      <Section title="Passkeys" variant="small">
        <Card testID="signin-passkeys-card">
          <Row
            testID="signin-passkeys-status"
            icon="faceid"
            title={passkeyCountLabel(passkeys.length)}
            trailing={
              has ? (
                <Pill testID="signin-passkeys-pill" tone="teal" icon="check-circle" label="Added" />
              ) : (
                <Pill testID="signin-passkeys-pill" tone="grey" icon="slash" label="None" />
              )
            }
          />
          {passkeys.map((passkey) => {
            // The raw label goes into the action, so an unnamed passkey asks "Remove this passkey?"; the word
            // "Passkey" is only what the row shows and reads out.
            const rawLabel = passkey.label.trim();
            const label = rawLabel === '' ? 'Passkey' : rawLabel;
            return (
              <Row
                key={passkey.id}
                testID={`signin-passkey-${passkey.id}`}
                title={label}
                subtitle={passkeyDetail(passkey)}
                separatorInset={space.lg}
                trailing={
                  canUsePasskey ? (
                    <ActionButton
                      testID={`signin-passkey-remove-${passkey.id}`}
                      action={{ kind: 'passkey-remove', passkeyId: passkey.id, label: rawLabel }}
                      label="Remove"
                      accessibilityLabel={`Remove passkey ${label}`}
                      {...controls}
                    />
                  ) : undefined
                }
              />
            );
          })}
          {!canUsePasskey ? (
            <Reason testID="signin-passkeys-reason">This shared account cannot use a passkey</Reason>
          ) : has ? (
            <ActionBar testID="signin-passkeys-actions">
              <ActionButton
                testID="signin-passkeys-remove-all"
                action={{ kind: 'passkeys-remove-all' }}
                label="Remove all passkeys"
                {...controls}
              />
            </ActionBar>
          ) : null}
        </Card>
      </Section>
    </Group>
  );
}
