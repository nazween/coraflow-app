import { createElement } from 'react';

import { useDetailActions } from '../slots';
import type { Activity } from '../types';

/**
 * Draws the component part 2 registered for the detail's action block, or nothing. The registered component is a value that
 * changes while the app runs, so it is made into an element here and not named in the screen's JSX.
 */
export function DetailActionsSlot({ activity }: { activity: Activity }) {
  const registered = useDetailActions();
  return registered ? createElement(registered, { activity }) : null;
}
