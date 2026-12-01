import React from 'react';

import { Pill, Row, type IconName, type PillTone } from '@/ui';

import type { SigninLogEntry, UserLogEntry } from '../schemas';

const SEPARATOR = ' · ';

function joined(parts: readonly (string | null)[]): string | undefined {
  const present = parts.filter((part): part is string => part !== null && part.trim() !== '');
  return present.length === 0 ? undefined : present.join(SEPARATOR);
}

/** The first line of a user log row: the person who was changed, or the best other thing the row names. */
export function userLogTitle(entry: UserLogEntry): string {
  return entry.user_name ?? entry.email ?? entry.phone_number ?? 'Unknown person';
}

/** The second line: the role the person had and the stored date text, exactly as the server sent it. */
export function userLogSubtitle(entry: UserLogEntry): string | undefined {
  return joined([entry.role, entry.at]);
}

/** The first line of a sign-in row: the name with the staff ID in brackets, or whichever of the two exists. */
export function signinLogTitle(entry: SigninLogEntry): string {
  if (entry.name !== null && entry.staff_id !== null) return `${entry.name} (${entry.staff_id})`;
  return entry.name ?? entry.staff_id ?? 'Unknown person';
}

/** The second line: what happened ("Has log in with PIN (app)") and the stored date text, exactly as sent. */
export function signinLogSubtitle(entry: SigninLogEntry): string | undefined {
  return joined([entry.description, entry.at]);
}

export interface ActionPillSpec {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/**
 * The pill of a user log row: Update in sky with a pencil, Delete in red with a cross, so that the word and the icon say
 * it as well as the colour. Any other word the website may have written shows as it is in grey; no action, no pill.
 */
export function actionPill(action: string | null): ActionPillSpec | null {
  if (action === null || action.trim() === '') return null;
  switch (action.trim().toLowerCase()) {
    case 'update':
      return { label: 'Update', icon: 'pencil', tone: 'sky' };
    case 'delete':
      return { label: 'Delete', icon: 'x-circle', tone: 'danger' };
    default:
      return { label: action.trim(), icon: 'history', tone: 'grey' };
  }
}

/** One row of the user activity log: a person, their role and the date, and a pill for what was done. */
export function UserLogRow({ entry }: { entry: UserLogEntry }) {
  const pill = actionPill(entry.action);
  return (
    <Row
      testID={`user-log-row-${entry.id}`}
      title={userLogTitle(entry)}
      subtitle={userLogSubtitle(entry)}
      trailing={pill ? <Pill testID={`user-log-action-${entry.id}`} label={pill.label} icon={pill.icon} tone={pill.tone} /> : undefined}
      chevron={false}
    />
  );
}

/** One row of the sign-in log: who, what happened and when. */
export function SigninLogRow({ entry }: { entry: SigninLogEntry }) {
  return <Row testID={`signin-log-row-${entry.id}`} title={signinLogTitle(entry)} subtitle={signinLogSubtitle(entry)} chevron={false} />;
}
