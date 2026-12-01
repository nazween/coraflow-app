/**
 * Plugs part 2 (approvals and the gate) into the screens of part 1 through its two seams (`../slots.ts`): the hub's Approvals and
 * Gate rows, and the floating footer of a pass's detail. `module.ts` imports this file, so it runs when the module is loaded.
 *
 * Registering the same components again changes nothing, and `resetSlots()` (tests) takes them away.
 */
import { setDetailFooter, setHubRows } from '../slots';
import { DetailFooter } from './components/DetailFooter';
import { HubRows } from './components/HubRows';

setHubRows(HubRows);
setDetailFooter(DetailFooter);
