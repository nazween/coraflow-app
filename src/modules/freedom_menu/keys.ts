import type { ModuleQueryKey } from '@/lib/query';
import { keys } from '@/lib/query';

/**
 * The query keys of the Freedom Menu module. Every key starts with `freedom_menu` (plan section 9.4). The whole price list is
 * one answer, so there is one key:
 *
 *   ['freedom_menu', 'list']     the mapped answer of GET /freedom-menu
 *
 * Nothing on the website writes the price list (Finance loads prices outside the portal), so there is no change notice and
 * the manifest has no `onNotice`: the screen asks again when its copy is older than five minutes (hooks.ts).
 */
export const freedomMenuKeys = keys('freedom_menu');

/** What GET /freedom-menu is stored under. */
export const FREEDOM_MENU_KEY: ModuleQueryKey = freedomMenuKeys.list();
