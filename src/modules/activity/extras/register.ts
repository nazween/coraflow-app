/**
 * Plugs part 2 of the activity module into part 1. `module.ts` imports this file, so the registration runs once, when the module
 * is loaded:
 *
 *   - the detail of an activity gets the "Attendance" row (`setDetailActions`, the slot of `../slots.ts`), drawn when the activity
 *     tracks attendance.
 *
 * The "Import" header action of the Activities screen is `components/ImportHeaderAction`: part 1 has no slot for the bar of that
 * screen yet, so the screen places the component itself (see README.md).
 */
import { setDetailActions } from '../slots';

import { AttendanceActions } from './components/AttendanceActions';

/** Registers the slots. Safe to call again (the tests do, after `resetSlots()`). */
export function registerExtras(): void {
  setDetailActions(AttendanceActions);
}

registerExtras();
