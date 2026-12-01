import React from 'react';

import { fetchUserLogPage } from '../api';
import { UserLogRow } from '../components/LogRow';
import { LogScreen, type LogScreenConfig } from '../components/LogScreen';
import { logListKey } from '../keys';
import type { UserLogEntry } from '../schemas';

const CONFIG: LogScreenConfig<UserLogEntry> = {
  testID: 'user-log',
  title: 'User activity log',
  searchPlaceholder: 'Search by name, email, phone or role',
  searchLabel: 'Search the user activity log',
  loadErrorTitle: "Couldn't load the user activity log",
  empty: {
    title: 'No activity yet',
    message: 'When someone updates or deletes a user, it will be listed here.',
    icon: 'history',
  },
  noMatch: { title: 'No one matches', message: 'Try a different name, email, phone number or role.' },
  listKey: (q) => logListKey('users', q),
  fetchPage: (q, cursor, signal) => fetchUserLogPage(q, cursor, signal),
  renderRow: (entry) => <UserLogRow entry={entry} />,
};

/**
 * `/m/activity_log/users` (LOG-01): who was updated or deleted, newest first, with a pill for Update or Delete. The date is
 * the website's own text, shown as it comes.
 */
export function UserLogScreen() {
  return <LogScreen config={CONFIG} />;
}
