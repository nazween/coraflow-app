import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { Pill } from '@/ui';

import type { LeagueMatch } from '../schemas';
import { STATUS_LOOK, matchStatus } from '../state';

/** The status of a match as a pill: an icon and a word ("Scheduled", "Live", "Full time", "Postponed", "Cancelled"). */
export function StatusPill({ match, style, testID }: { match: LeagueMatch; style?: StyleProp<ViewStyle>; testID?: string }) {
  const look = STATUS_LOOK[matchStatus(match)];
  return <Pill label={look.label} icon={look.icon} tone={look.tone} style={style} testID={testID} />;
}
