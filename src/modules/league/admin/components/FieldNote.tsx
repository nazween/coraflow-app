import React from 'react';
import { View } from 'react-native';

import { Icon, Text, useTheme } from '@/ui';

/**
 * The line under a control that has no message line of its own (a Stepper, a Switch): a hint in muted ink, or an error in red
 * with an alert icon, so the state is never colour alone. Renders nothing when it has neither.
 */
export function FieldNote({ error, hint, testID }: { error?: string; hint?: string; testID?: string }) {
  const { color, space } = useTheme();
  const text = error ?? hint;
  if (!text) return null;
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, marginHorizontal: space.xs }}>
      {error ? <Icon name="alert" size={15} color={color.danger} /> : null}
      <Text role="caption" tone={error ? 'danger' : 'muted'} accessibilityRole={error ? 'alert' : undefined} style={{ flexShrink: 1 }}>
        {text}
      </Text>
    </View>
  );
}
