import { defineModule } from '@/lib/modules';

import { eventNoticeKeys } from './keys';
import './manage/register';
import { manageOutbox } from './manage/outbox';
import { eventOutbox } from './outbox';

/**
 * Events, part 1 (EVT-01 to EVT-08, wave B plan 3.4): the upcoming events as cards, the past events, one event with Join and
 * Leave (or "Choose a team" for a team event), the team cards with "Join this team", and who is on the event.
 *
 * Part 2 (task B-APP-08, `manage/`; EVT-09 to EVT-15): the manage list, a new event (for everyone or for teams), editing, deleting,
 * adding places, telling staff again (broadcast) and sharing the public link. It fills the two slots in `slots.ts`
 * (`manage/register`, imported above) and adds to this manifest the four outbox kinds create, update, delete and capacity, and
 * the link of the website's events page (`/portal/events`) to `/m/event/manage`.
 *
 * There is no `quickAction`: Home's `upcoming_events` tile is named by the server and opens `/m/event`.
 *
 * A notice about an event (`event`: created, updated, deleted, capacity_changed, joined, left, team_joined) makes the lists, the
 * event and its teams and people stale (the default), and Home's summary with it, because Home shows the next events.
 *
 * Part 1's three outbox kinds are the writes: `join`, `leave` and `team_join` change the cached event at once and are put back,
 * with the server's sentence in a toast, when the server refuses them (a 409 `ended`, `full`, `team_full`, `teams_final`...). Part 2's
 * four do the same for their own writes: `create` shows a "Waiting to send" row in the manage list, `update`, `delete` and
 * `capacity` change the cached event (or take it away) at once. The broadcast is not an outbox kind: it is never queued for later.
 */
export default defineModule({
  id: 'event',
  title: 'Events',
  icon: 'ticket',
  group: 'everyday',
  order: 60,
  entry: '/m/event',
  menuCap: 'event.menu',
  keywords: ['party', 'sport', 'tournament'],
  onNotice: eventNoticeKeys,
  links: [
    { web: '/portal/events/upcoming', app: () => '/m/event' },
    { web: '/portal/events/history', app: () => '/m/event/history' },
    { web: '/portal/events/:id/join', app: (params) => `/m/event/${params.id}/teams` },
    { web: '/events', app: () => '/m/event' },
    { web: '/portal/events', app: () => '/m/event/manage' },
  ],
  outbox: { ...eventOutbox, ...manageOutbox },
});
