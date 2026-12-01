import React from 'react';
import { View } from 'react-native';

import { Button, Group, useTheme } from '@/ui';

import type { HomeShortcut } from '../types';

export interface ShortcutRowProps {
  /** The shortcuts whose module is installed. */
  shortcuts: readonly HomeShortcut[];
  onOpen: (shortcut: HomeShortcut) => void;
}

/**
 * The shortcuts the server lists for a role (Security check, Today's departures): one wide button each, side by side, so
 * the person at the gate reaches them without the launcher. At large text sizes they wrap onto their own lines.
 */
export function ShortcutRow({ shortcuts, onOpen }: ShortcutRowProps) {
  const { space } = useTheme();
  if (shortcuts.length === 0) return null;

  return (
    <Group testID="home-shortcuts">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {shortcuts.map((shortcut) => (
          <View key={shortcut.id} style={{ flexGrow: 1, flexBasis: '45%' }}>
            <Button
              testID={`home-shortcut-${shortcut.id}`}
              variant="tinted"
              size="sm"
              block
              icon={shortcut.icon}
              label={shortcut.label}
              onPress={() => onOpen(shortcut)}
            />
          </View>
        ))}
      </View>
    </Group>
  );
}
