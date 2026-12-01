import React from 'react';

import { fetchSigninLogPage } from '../api';
import { SigninLogRow } from '../components/LogRow';
import { LogScreen, type LogScreenConfig } from '../components/LogScreen';
import { logListKey } from '../keys';
import type { SigninLogEntry } from '../schemas';

const CONFIG: LogScreenConfig<SigninLogEntry> = {
  testID: 'signin-log',
  title: 'Sign-in log',
  searchPlaceholder: 'Search by name or staff ID',
  searchLabel: 'Search the sign-in log',
  loadErrorTitle: "Couldn't load the sign-in log",
  empty: {
    title: 'No sign-ins yet',
    message: 'Sign-ins and sign-outs, from the website and the app, will be listed here.',
    icon: 'key',
  },
  noMatch: { title: 'No one matches', message: 'Try a different name or staff ID.' },
  listKey: (q) => logListKey('signins', q),
  fetchPage: (q, cursor, signal) => fetchSigninLogPage(q, cursor, signal),
  renderRow: (entry) => <SigninLogRow entry={entry} />,
};

/**
 * `/m/activity_log/signins` (LOG-02): sign-ins and sign-outs, newest first. The date is the website's own text, shown as it
 * comes. Search looks in the name and the staff ID.
 */
export function SigninLogScreen() {
  return <LogScreen config={CONFIG} />;
}
