import { createElement } from 'react';

import { useDetailActions, useHubHeaderAction } from '../slots';
import type { EventDetail } from '../types';

/**
 * Draws the component part 2 registered for the header of the hub, or nothing. The registered component is a value that
 * changes while the app runs, so it is made into an element here and not named in the screen's JSX.
 */
export function HubHeaderSlot() {
  const registered = useHubHeaderAction();
  return registered ? createElement(registered) : null;
}

export interface DetailActionsSlotProps {
  event: EventDetail;
  /** True while `event` is only the row of a list, with no teams and no activity. */
  placeholder: boolean;
}

/** Draws the component part 2 registered for the detail's action block, or nothing. */
export function DetailActionsSlot({ event, placeholder }: DetailActionsSlotProps) {
  const registered = useDetailActions();
  return registered ? createElement(registered, { event, placeholder }) : null;
}
