/**
 * The shell of the three lists of this task (task C-APP-AUD-03): the bar with Back and, for a person who may write, the New button; and
 * the block above the rows that holds the offline banner and the filter chips. The rows and the states live in the workflow kit's
 * `CursorList`, which each list fills itself.
 */
import React, { type ReactNode, type RefObject } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { GlassButton, NavBar, OfflineBanner, useTheme } from '@/ui';

import { AUDIT_MODULE } from '../../api';

export interface ListBarProps {
  testID: string;
  title: string;
  onBack: () => void;
  /** The bar's New button: what a screen reader calls it, and what it opens. Left out for a person who may not write. */
  newLabel?: string;
  newRef?: RefObject<View | null>;
  onNew?: () => void;
}

/** The bar of a list: Back, the title, and the New button for a person who has the write permission. */
export function ListBar({ testID, title, onBack, newLabel, newRef, onNew }: ListBarProps) {
  return (
    <NavBar
      testID={`${testID}-nav`}
      title={title}
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: onBack }}
      trailing={onNew && newLabel ? <GlassButton ref={newRef} icon="plus" accessibilityLabel={newLabel} testID={`${testID}-new`} onPress={onNew} /> : undefined}
    />
  );
}

/** Above the rows, in every state: the offline banner (the app's one, with the count of changes waiting) and the filters. */
export function ListHeader({ children, testID }: { children: ReactNode; testID: string }) {
  const { space } = useTheme();
  const online = useIsOnline();
  const { pending } = useOutbox(AUDIT_MODULE);
  return (
    <View testID={testID} style={{ gap: space.sm, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="audit-offline" status="offline" pendingCount={pending} /> : null}
      {children}
    </View>
  );
}
