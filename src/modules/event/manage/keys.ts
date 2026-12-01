/**
 * The query keys and routes of events, part 2. Every key starts with `event` (plan section 9.4), under the same root as part 1's, so
 * a change notice for an event reaches the manage list too:
 *
 *   ['event', 'list', {scope: 'manage'}]    every event the person may manage, newest first (an infinite query)
 *
 * The routes are plain text: modules reach each other by route only.
 */
import { eventKeys, eventListKey } from '../keys';

export { afterWriteKeys, eventDetailKey, eventKeys, eventListKey } from '../keys';

/** The manage list: every event, for a person who has `event.create`. */
export const manageListKey = eventListKey('manage');

/** What matches the manage list and every other list of events. */
export const listRoot = eventKeys.list();

export const MANAGE_ROUTE = '/m/event/manage';
export const NEW_ROUTE = '/m/event/new';
export const editRoute = (id: number | string): string => `/m/event/${id}/edit`;
export const broadcastRoute = (id: number | string): string => `/m/event/${id}/broadcast`;
