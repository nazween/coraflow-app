import React, { useRef } from 'react';
import { View } from 'react-native';

import { Button, Icon, Text, useTheme, type IconName } from '@/ui';

import { actionKey, type SigninAction } from '../actions';

/** What a card's button hands to the screen: the action, and the button itself so that focus can return to it. */
export type RunAction = (action: SigninAction, opener: React.RefObject<View | null>) => void;

/** What every card needs to draw its controls. */
export interface ControlProps {
  /** The action that is running now (see `actionKey`), or null. While one runs every control waits. */
  busyKey: string | null;
  /** False offline: every control is grey. */
  online: boolean;
  onAction: RunAction;
}

/** A small secondary button of a card: 44 pt, with a label, busy while its own action runs and grey while another does. */
export function ActionButton({
  action,
  label,
  accessibilityLabel,
  icon,
  busyKey,
  online,
  onAction,
  testID,
}: ControlProps & {
  action: SigninAction;
  label: string;
  accessibilityLabel?: string;
  icon?: IconName;
  testID: string;
}) {
  const ref = useRef<View>(null);
  const loading = busyKey === actionKey(action);
  const disabled = !loading && (!online || busyKey !== null);

  return (
    <Button
      ref={ref}
      testID={testID}
      size="sm"
      variant="secondary"
      icon={icon}
      label={label}
      accessibilityLabel={accessibilityLabel ?? label}
      loading={loading}
      disabled={disabled}
      onPress={() => onAction(action, ref)}
    />
  );
}

/** The buttons of a card, side by side and wrapping, with the card's own padding. */
export function ActionBar({ children, testID }: { children: React.ReactNode; testID?: string }) {
  const { space } = useTheme();
  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, padding: space.lg, alignItems: 'center' }}
    >
      {children}
    </View>
  );
}

/** The one line that says why a card has no controls. It is plain text, not a control. */
export function Reason({ children, testID }: { children: string; testID: string }) {
  const { color, space } = useTheme();
  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md }}
    >
      {/* A 2 pt optical nudge, not a spacing step: it lines the 16 pt glyph up with the first line of subhead text. */}
      <View style={{ paddingTop: 2 }}>
        <Icon name="info" size={16} color={color.muted} />
      </View>
      <Text role="subhead" tone="muted" style={{ flex: 1 }}>
        {children}
      </Text>
    </View>
  );
}
