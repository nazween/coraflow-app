import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { EmptyState, type StateAction } from './EmptyState';

export interface ForbiddenStateProps {
  /** Default "You don't have access". */
  title?: string;
  /** Default: says the account cannot open this and who to ask. */
  message?: string;
  /** An optional way out, such as "Go back". */
  action?: StateAction;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * What a screen shows when the server answered 403: the person is signed in but may not open this. It says so in
 * plain words and does not offer "Try again", because the answer will not change by asking again.
 */
export function ForbiddenState({
  title = "You don't have access",
  message = "Your account can't open this. If you need it, ask your head of department.",
  action,
  style,
  testID = 'forbidden-state',
}: ForbiddenStateProps) {
  return <EmptyState testID={testID} icon="lock" tone="fill" title={title} message={message} action={action} style={style} />;
}
