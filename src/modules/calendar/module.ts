import { defineModule } from '@/lib/modules';

import { calendarOutbox } from './outbox';

/**
 * The portal calendar (CAL-01 to CAL-05, wave B plan 3.8): a month with a coloured dot for each entry and the chosen day's
 * entries under it, read by everybody, and for the Human Resources department and Admins adding, editing and deleting entries.
 * This is the calendar of resort dates the website keeps, not the Activities module's calendar.
 *
 * There is no `quickAction`: Home names its own tiles. There is no push for the calendar (none exists on the website).
 *
 * A notice about an entry (`entry`: created, updated, deleted) makes every cached month stale (the default keys start with
 * `['calendar', 'list']`). The server has no read of a single entry, so there is no detail to refresh, and nothing here waits on
 * a person, so the Inbox counts and Home's summary are left alone.
 *
 * The three outbox kinds are the writes: `create`, `update` and `delete` change the cached months at once and are put back, with
 * the server's sentence in a toast, when the server refuses them.
 */
export default defineModule({
  id: 'calendar',
  title: 'Calendar',
  icon: 'cal',
  group: 'everyday',
  order: 80,
  entry: '/m/calendar',
  menuCap: 'calendar.menu',
  keywords: ['schedule', 'dates', 'resort'],
  links: [
    { web: '/portal/calendar', app: () => '/m/calendar' },
    { web: '/portal/calendar/manage', app: () => '/m/calendar' },
  ],
  outbox: calendarOutbox,
});
