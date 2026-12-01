/**
 * Plugs part 2 (manage, create, edit, delete, add places, tell staff and share the link) into the screens of part 1 through its two
 * seams (`../slots.ts`): the "Manage" button in the navigation bar of the upcoming events, and the block of actions on an event's
 * detail. `module.ts` imports this file, so it runs when the module is loaded.
 *
 * Registering the same components again changes nothing, and `resetSlots()` (tests) takes them away.
 */
import { setDetailActions, setHubHeaderAction } from '../slots';
import { DetailActions } from './components/DetailActions';
import { HubHeaderButtons } from './components/HubHeaderButtons';

setHubHeaderAction(HubHeaderButtons);
setDetailActions(DetailActions);
