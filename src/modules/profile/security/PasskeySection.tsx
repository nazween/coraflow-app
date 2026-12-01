import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { formatDate } from '@/lib/format';
import { Button, Card, Group, IconCircle, Row, Section, Text, useTheme } from '@/ui';

import type { PasskeyItem } from './api';
import { PASSKEY_PHONE_CANNOT } from './copy';

export interface PasskeySectionProps {
  items: readonly PasskeyItem[];
  /**
   * Whether this phone can create a passkey: true, false, or null while that is being found out. The list and "Remove" work either
   * way; only the way to add one depends on it.
   */
  phoneCanAdd: boolean | null;
  /** The id of the passkey being removed, or null. */
  removingId: string | null;
  /** A write is running: the buttons wait. */
  disabled: boolean;
  onAdd: () => void;
  onRemove: (item: PasskeyItem) => void;
}

/** "Added 12 Nov 2026 · Last used 3 Dec 2026", or "· Never used". The dates are Maldives dates. */
export function passkeySubtitle(item: Pick<PasskeyItem, 'createdAt' | 'lastUsedAt'>): string {
  const added = formatDate(item.createdAt, { year: 'auto' });
  const used = formatDate(item.lastUsedAt, { year: 'auto' });
  return [added ? `Added ${added}` : null, used ? `Last used ${used}` : 'Never used'].filter(Boolean).join(' · ');
}

/**
 * The passkeys (PROF-10, PROF-11): one row for each, with its label, the day it was added, the day it was last used and a Remove
 * button; and the card of the mockup that offers "Add a passkey". The sheet that adds one is the screen's (`PasskeySheet`).
 */
export function PasskeySection({ items, phoneCanAdd, removingId, disabled, onAdd, onRemove }: PasskeySectionProps) {
  const { space } = useTheme();
  const first = items.length === 0;

  return (
    <Group testID="security-passkeys">
      <Section title="Passkeys" variant="small">
        {items.length > 0 ? (
          <Card>
            {items.map((item) => (
              <Row
                key={item.id}
                testID={`security-passkey-${item.id}`}
                icon="key"
                title={item.label}
                subtitle={passkeySubtitle(item)}
                chevron={false}
                trailing={
                  <Button
                    testID={`security-passkey-remove-${item.id}`}
                    label="Remove"
                    accessibilityLabel={`Remove passkey ${item.label}`}
                    variant="secondary"
                    size="sm"
                    loading={removingId === item.id}
                    disabled={disabled && removingId !== item.id}
                    onPress={() => onRemove(item)}
                  />
                }
              />
            ))}
          </Card>
        ) : null}

        {phoneCanAdd === null ? null : (
          <Card padded style={{ marginTop: first ? 0 : space.md }}>
            {phoneCanAdd ? (
              <View testID="security-passkey-offer" style={[styles.offer, { gap: space.md }]}>
                <IconCircle icon={Platform.OS === 'ios' ? 'faceid' : 'key'} tone="sky" />
                <View style={[styles.offerText, { gap: space.xs }]}>
                  <Text role="callout">Sign in faster with a passkey</Text>
                  <Text role="caption" tone="muted">
                    Use Face ID or your screen lock instead of typing your password. It can&rsquo;t be phished or forgotten.
                  </Text>
                </View>
                <Button
                  testID="security-passkey-add"
                  label="Add a passkey"
                  icon="plus"
                  variant={first ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={disabled}
                  onPress={onAdd}
                />
              </View>
            ) : (
              <Text testID="security-passkey-unsupported" role="subhead" tone="muted">
                {PASSKEY_PHONE_CANNOT}
              </Text>
            )}
          </Card>
        )}
      </Section>
    </Group>
  );
}

const styles = StyleSheet.create({
  offer: { alignItems: 'flex-start' },
  offerText: { alignSelf: 'stretch' },
});
