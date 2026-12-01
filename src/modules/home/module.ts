import { defineModule } from '@/lib/modules';

import { HOME_SUMMARY_ROOT } from './keys';
import { REORDER_KIND } from './extras/api';
import { HomeTab } from './extras/HomeTab';
import { reorderHandler } from './extras/quickActions';

/**
 * The Home tab (wave A plan 3.1). It has a tab and no launcher tile: `menuCap` is the module's own `home.menu`, a key the
 * server never grants, so the module never reaches the Apps screen. The screen reads GET /home, and a change notice that
 * names `['home', 'summary']` refetches it (an exit pass approved, a task assigned, a WiFi request: each module returns
 * that key from its own `onNotice` next to its own keys).
 *
 * The tab is `HomeTab` (extras/): the Home screen with the Admin Home extras passed in. The one outbox kind is `reorder`: the new
 * order of the quick-action tiles, saved with PUT /me/quick-actions (extras/quickActions.ts).
 */
export default defineModule({
  id: 'home',
  title: 'Home',
  icon: 'home',
  group: 'everyday',
  order: 0,
  entry: '/(tabs)/home',
  menuCap: 'home.menu',
  tab: { slot: 'home', component: HomeTab },
  links: [{ web: '/home', app: () => '/(tabs)/home' }],
  onNotice: () => [[...HOME_SUMMARY_ROOT]],
  outbox: { [REORDER_KIND]: reorderHandler },
  persist: true,
});
