import { defineModule } from '@/lib/modules';

import { InboxSection } from './components/InboxSection';
import { buggyNoticeKeys } from './keys';
import { buggyOutbox } from './outbox';

/** A route id from a web link: digits only, so nothing else is ever made into a route. */
const ID = /^\d+$/;

/**
 * Buggy maintenance (BUG-01 to BUG-05, wave B plan 3.7): the requests (a person's own; the maintenance team and Admins see every
 * one), a new request, one request with its progress line, Cancel while it is pending or assigned, and the manager's update
 * (status, assignee, notes).
 *
 * There is no `quickAction`: Home's "Buggy" tile and its "Needs you" row are named by the server and open `/m/buggy`.
 *
 * Inbox: the "Buggy requests" section (`buggy.manage`) counts the pending requests (`buggy.pending` of the Inbox counts) and shows
 * the first three.
 *
 * A notice about a request makes the whole module stale (the lists, the request, the department's open request, the Inbox rows) and
 * the Inbox counts with it, because a pending request waits on the maintenance team. Home's summary has no number for it.
 *
 * The three outbox kinds are the writes: `create` shows as a "Sending" row on the list until the server answers (and as an error
 * row when it refuses), `cancel` and `update` change the cached request at once and put it back when refused.
 */
export default defineModule({
  id: 'buggy',
  title: 'Buggy',
  icon: 'buggy',
  group: 'everyday',
  order: 40,
  entry: '/m/buggy',
  menuCap: 'buggy.menu',
  keywords: ['cart', 'repair', 'maintenance'],
  inbox: {
    title: 'Buggy requests',
    cap: 'buggy.manage',
    count: (inbox) => inbox.counts['buggy.pending'] ?? 0,
    component: InboxSection,
  },
  onNotice: buggyNoticeKeys,
  links: [
    { web: '/buggy', app: () => '/m/buggy' },
    { web: '/buggy/create', app: () => '/m/buggy/new' },
    { web: '/buggy/:id', app: ({ id }) => (ID.test(id) ? `/m/buggy/${id}` : '/m/buggy') },
  ],
  outbox: buggyOutbox,
});
