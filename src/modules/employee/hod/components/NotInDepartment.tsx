import React from 'react';

import { EmptyState, type StateAction } from '@/ui';

export const NOT_IN_DEPARTMENT_TITLE = 'This person is not in your department';
export const NOT_IN_DEPARTMENT_MESSAGE = 'They may have moved, or the link is old. Go back to your list to find them.';

export interface NotInDepartmentProps {
  /** A button under the words, such as "Back to employees". */
  action?: StateAction;
  testID?: string;
}

/**
 * What a 404 from the head-of-department routes means. The server answers 404 both for a person who does not exist and for a
 * person of another department (and never says which), so the screen says only what it can know.
 */
export function NotInDepartment({ action, testID = 'hod-not-found' }: NotInDepartmentProps) {
  return <EmptyState testID={testID} title={NOT_IN_DEPARTMENT_TITLE} message={NOT_IN_DEPARTMENT_MESSAGE} icon="people" tone="sand" action={action} />;
}
