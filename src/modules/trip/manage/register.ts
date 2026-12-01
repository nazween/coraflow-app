/**
 * Plugs part 2 into part 1's two slots (`../slots.ts`). The manifest imports this file, so it runs once when the module loads:
 *
 *   - the header of the upcoming trips screen gets "Manage" (`trip.manage_list`) and "Trip desk" (`trip.security`);
 *   - a trip's detail gets "Edit trip" and "Participants" when `can.manage`, and "Roll call" when `can.roll_call`.
 *
 * Each component checks its own right and draws nothing when the person has none, so registering them for everybody is safe.
 */
import { setDetailActions, setHubHeaderAction } from '../slots';
import { DetailActions } from './components/DetailActions';
import { HubHeaderButtons } from './components/HeaderButtons';

/** Registers the two slot components. Calling it again does nothing new (the slots ignore a component they already hold). */
export function registerManage(): void {
  setHubHeaderAction(HubHeaderButtons);
  setDetailActions(DetailActions);
}

registerManage();
