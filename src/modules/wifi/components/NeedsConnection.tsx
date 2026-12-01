import React from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';

import { NEEDS_CONNECTION_MESSAGE } from '@/lib/net';
import { toast } from '@/ui';

export interface NeedsConnectionProps {
  /** True while the phone has no connection: a press on anything inside answers "Needs a connection". */
  offline: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Wraps a control that cannot work without a connection. Online it does nothing: it is a disabled wrapper that takes no touch.
 * Offline the control inside is greyed by its owner (`disabled`), and a press that lands on it, which the control itself ignores,
 * reaches this wrapper and shows the toast "Needs a connection" (the mockup: the controls are `aria-disabled` and tapping one shows
 * the note).
 *
 * The wrapper is always in the tree, so the control inside is not rebuilt when the connection comes and goes. It is not an
 * accessibility element of its own, so a screen reader still finds the control inside, announced as dimmed.
 */
export function NeedsConnection({ offline, children, style }: NeedsConnectionProps) {
  return (
    <Pressable
      accessible={false}
      disabled={!offline}
      style={style}
      onPress={() => {
        toast({ message: NEEDS_CONNECTION_MESSAGE, tone: 'info' });
      }}
    >
      {children}
    </Pressable>
  );
}
