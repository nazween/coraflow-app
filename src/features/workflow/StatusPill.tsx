import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { Pill, type IconName, type PillTone } from '@/ui';

export interface StatusPillProps {
  /** The colour family: `teal` done, `sky` waiting, `coral` needs a look, `danger` refused, `grey` neutral, `lagoon` plain. */
  tone: PillTone;
  /** Required: a status is never colour alone. */
  icon: IconName;
  /** The status word, in sentence case: "Waiting for you", "Approved". */
  label: string;
  /** What a screen reader says instead of the word. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The mockup's `.pill` for a record's status: an icon and a word on a tint. It is the UI kit's `Pill` with the three
 * props every Wave B status needs (`{tone, icon, label}`), so a module's status table is plain data:
 *
 *     const STATUS = { pending: { tone: 'coral', icon: 'clock', label: 'Waiting for you' }, ... } as const;
 *     <StatusPill {...STATUS[pass.status]} />
 */
export function StatusPill({ tone, icon, label, accessibilityLabel, style, testID = 'status-pill' }: StatusPillProps) {
  return <Pill tone={tone} icon={icon} label={label} accessibilityLabel={accessibilityLabel} style={style} testID={testID} />;
}
