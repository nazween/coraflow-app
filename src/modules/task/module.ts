import { defineModule } from '@/lib/modules';

import { InboxSection } from './components/InboxSection';
import { taskNoticeKeys } from './keys';
import { taskOutbox } from './outbox';

/** A route id from a web link: digits only, so nothing else is ever made into a route. */
const ID = /^\d+$/;

/**
 * Tasks (wave B, section 3.6; TASK-01 to TASK-08): the lists "To me", "By me" and History with the open counts, the task with its
 * status chips, comments, audit photos, Edit and Delete, a new-task form and an edit form, and the Tasks section of the Inbox.
 *
 * There is no `quickAction`: Home's tiles `tasks` and `my_tasks` and the "Needs you" row `task.open` are named by the server and
 * open `/m/task`.
 *
 * Inbox: the Tasks section (`task.access`) counts the open tasks given to the person (`task.open` of the Inbox counts) and shows
 * the first three, soonest due first. The Inbox tab draws the title and the count; the component draws only the rows.
 *
 * A `task` or `comment` notice (a task made, changed, finished or deleted, or a comment added or removed, on the website or on
 * another phone) makes the lists, the counts, the task and its thread stale, and also the Inbox counts (an open task waits on its
 * assignee) and Home's summary. There is no polling of its own.
 *
 * The six outbox kinds are the writes. `create` and `comment_add` show as "Sending" rows (and as "Not sent" rows when the server
 * refuses them); `update`, `status`, `delete` and `comment_remove` change the cached task at once and are put back when refused.
 */
export default defineModule({
  id: 'task',
  title: 'Tasks',
  icon: 'tasks',
  group: 'operations',
  order: 60,
  entry: '/m/task',
  menuCap: 'task.menu',
  keywords: ['todo', 'jobs', 'assign'],
  inbox: {
    title: 'Tasks',
    cap: 'task.access',
    count: (inbox) => inbox.counts['task.open'] ?? 0,
    component: InboxSection,
  },
  onNotice: taskNoticeKeys,
  links: [
    { web: '/tasks', app: () => '/m/task' },
    { web: '/tasks/:id', app: ({ id }) => (ID.test(id) ? `/m/task/${id}` : '/m/task') },
  ],
  outbox: taskOutbox,
});
