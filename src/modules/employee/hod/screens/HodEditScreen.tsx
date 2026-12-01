import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ErrorState, ForbiddenState, NavBar, OfflineBanner, Screen, SkeletonRow, toast, type ErrorLike } from '@/ui';

import {
  EmployeeForm,
  FormScroll,
  buildUpdateBody,
  detailToFormValues,
  parseEmployeeOptions,
  refreshEmployees,
  useBlockScreenCapture,
  useGoBack,
  useRetryKey,
  type EmployeeFormValues,
} from '../../shared';
import { updateHodEmployee } from '../api';
import { NotInDepartment } from '../components/NotInDepartment';
import { useHodEmployee } from '../hooks';
import { hodKeys } from '../keys';
import { HOD_HOME } from '../routes';

export interface HodEditScreenProps {
  /** `users.id`, from the route. */
  id: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/**
 * `/m/employee/hod/[id]/edit` (EMP-14): changes a person of the department. The form has the personal fields and the position;
 * department, role, status and the permission switches do not exist here, and the server refuses them. The position is required
 * and goes with every change (the server's rule, as the website's form). Only what changed is sent, so an unchanged phone number
 * or email is left alone; if nothing changed, nothing is sent. A 422 appears under its field. It needs a connection.
 */
export function HodEditScreen({ id }: HodEditScreenProps) {
  useBlockScreenCapture();
  const client = useQueryClient();
  const goBack = useGoBack(HOD_HOME);
  const online = useIsOnline();
  const hod = useCan('employee.hod');
  const detail = useHodEmployee(id, hod);
  const options = useMemo(() => parseEmployeeOptions({}), []);

  const current = useMemo(() => (detail.data ? detailToFormValues(detail.data) : null), [detail.data]);
  // What the form started from stays fixed: a refresh that arrives while the person is typing (a change notice) must not
  // move the baseline, or the edit would send the other person's newer values back as if they were this person's changes.
  const [initial, setInitial] = useState<EmployeeFormValues | null>(null);
  if (initial === null && current !== null) setInitial(current);
  const retry = useRetryKey();

  const frame = (children: React.ReactNode) => (
    <Screen
      scroll="list"
      testID="hod-edit-screen"
      navBar={<NavBar title="Edit employee" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <FormScroll>
        {!online ? <OfflineBanner status="offline" /> : null}
        {children}
      </FormScroll>
    </Screen>
  );

  // A 403 or 404 counts even when an older answer is cached (TanStack Query keeps it after a failed refetch): the form of a
  // person who has left the department must not stay open with their details. Other failures only matter with no data.
  const errorStatus = detail.isError ? statusOf(detail.error) : 0;
  if (!hod || errorStatus === 403) return frame(<ForbiddenState testID="hod-forbidden" />);
  if (errorStatus === 404) {
    return frame(<NotInDepartment />);
  }
  const failure = detail.isError && !detail.data ? detail.error : null;
  if (failure) {
    return frame(
      <ErrorState
        testID="hod-edit-error"
        title="Couldn't load this person"
        error={failure as ErrorLike}
        onRetry={() => void detail.refetch()}
        retrying={detail.isRefetching}
      />,
    );
  }
  if (!detail.data || !initial) return frame(<SkeletonRow testID="hod-edit-skeleton" count={5} leading="none" lines={1} card />);
  if (!detail.data.manageable) return frame(<ForbiddenState testID="hod-forbidden" message="Your account can't change this person." />);

  const person = detail.data;
  const submit = async (values: EmployeeFormValues) => {
    const body = buildUpdateBody(initial, values, { mode: 'hod', showAdminFields: false });
    if (Object.keys(body).length === 0) {
      toast({ message: 'Nothing to save. No changes were made.', tone: 'info' });
      goBack();
      return;
    }
    let saved: Awaited<ReturnType<typeof updateHodEmployee>>;
    try {
      saved = await updateHodEmployee(person.id, body, retry.keyFor(body));
    } catch (error) {
      // A final refusal (a 422, a 409) must not be replayed for the next press; a lost answer keeps its key.
      retry.settle(error);
      throw error;
    }
    retry.done();
    client.setQueryData(hodKeys.detail(person.id), { data: saved, meta: {} });
    refreshEmployees(client);
    toast({ message: 'Changes saved', tone: 'success' });
    goBack();
  };

  return frame(
    <EmployeeForm mode="hod" intent="edit" options={options} initialValues={initial} onSubmit={submit} disabled={!online} />,
  );
}
