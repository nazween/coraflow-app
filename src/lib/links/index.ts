/**
 * Deep links (see README.md in this folder). Pure functions: nothing here navigates.
 *
 *  - `resolveLink(input, {resolveWebUrl, can})`  push data, universal link, coraflow:// link or web path -> what to do
 *  - `matchPattern` / `fill`                      "/exitpass/:id" + "/exitpass/42" -> {id}; "/m/exit_pass/:id" + {id} -> path
 *  - `setPendingLink` / `takePendingLink`         one slot for a link that arrives before sign-in or unlock
 *  - `normalizeAppRoute`                          the gate every route passes before it reaches the navigator
 */
export { resolveLink } from './router';
export { fill, matchPattern } from './patterns';
export type { PatternParams } from './patterns';
export {
  PENDING_LINK_TTL_MS,
  clearPendingLink,
  hasPendingLink,
  setPendingLink,
  takePendingLink,
} from './pending';
export {
  FOUNDATION_ROUTES,
  HOME_ROUTE,
  INBOX_ROUTE,
  RETIRED_MODULES,
  RETIRED_WEB_PATHS,
  TAB_NAMES,
  accessCapabilityFor,
  isRetiredRoute,
  isRetiredWebPath,
  moduleOfRoute,
  normalizeAppRoute,
} from './routes';
export { PORTAL_HOSTS } from './parse';
export type { LinkDeps, LinkInput, LinkResult, PushLinkData } from './types';
