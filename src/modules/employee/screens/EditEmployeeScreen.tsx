import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { EmptyState, ErrorState, ForbiddenState, NavBar, OfflineBanner, Screen, SkeletonRow, toast, type ErrorLike } from '@/ui';

import { updateEmployee } from '../api';
import { EmployeeForm } from '../components/EmployeeForm';
import { FormScroll } from '../components/FormScroll';
import { useBlockScreenCapture, useEmployee, useEmployeeOptions } from '../hooks';
import { employeeKeys } from '../keys';
import { refreshEmployees, useGoBack } from '../navigation';
import { useRetryKey } from '../retryKey';
import { buildUpdateBody, detailToFormValues, type EmployeeDetail, type EmployeeFormValues } from '../schemas';

export interface EditEmployeeScreenProps {
  /** `users.id`, from the route. */
  id: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/**
 * `/m/employee/[id]/edit` (EMP-05, EMP-07): changes a person. Everyone with `employee.hr` edits the personal fields;
 * department, position, role, status and the permission switches appear, and are sent, only with `employee.admin_fields`.
 * The staff ID is shown but cannot be changed. Only what changed is sent; if nothing did, nothing is.
 */
export function EditEmployeeScreen({ id }: EditEmployeeScreenProps) {
  useBlockScreenCapture();
  const client = useQueryClient();
  const goBack = useGoBack();
  const online = useIsOnline();
  const hr = useCan('employee.hr');
  const adminFields = useCan('employee.admin_fields');
  const detail = useEmployee(id, hr);
  const options = useEmployeeOptions(hr);

  const flagKeys = useMemo(() => options.data?.flags.map((flag) => flag.key) ?? [], [options.data]);
  // The switches come from the pick lists, so the form's values wait for both answers.
  const current = useMemo(
    () => (detail.data && options.data ? detailToFormValues(detail.data, flagKeys) : null),
    [detail.data, options.data, flagKeys],
  );
  // What the form started from stays fixed: a refresh that arrives while the person is typing (a change notice) must not
  // move the baseline, or the edit would send the other person's newer values back as if they were this person's changes.
  const [initial, setInitial] = useState<EmployeeFormValues | null>(null);
  if (initial === null && current !== null) setInitial(current);
  const retry = useRetryKey();

  const frame = (children: React.ReactNode) => (
    <Screen scroll="list" testID="employee-edit-screen" navBar={<NavBar title="Edit employee" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
      <FormScroll>
        {!online ? <OfflineBanner status="offline" /> : null}
        {children}
      </FormScroll>
    </Screen>
  );

  const failure = detail.isError && !detail.data ? detail.error : options.isError && !options.data ? options.error : null;
  if (!hr || statusOf(failure) === 403) return frame(<ForbiddenState testID="employee-forbidden" />);
  if (statusOf(failure) === 404) {
    return frame(<EmptyState testID="employee-edit-not-found" title="We can't find that person" message="They may have been deleted." icon="people" tone="sand" />);
  }
  if (failure) {
    return frame(
      <ErrorState
        testID="employee-edit-error"
        title="Couldn't load this person"
        error={failure as ErrorLike}
        onRetry={() => {
          void detail.refetch();
          void options.refetch();
        }}
        retrying={detail.isRefetching || options.isRefetching}
      />,
    );
  }
  if (!detail.data || !options.data || !initial) return frame(<SkeletonRow testID="employee-edit-skeleton" count={5} leading="none" lines={1} card />);
  if (!detail.data.manageable) return frame(<ForbiddenState testID="employee-forbidden" message="Your account can't change this person." />);

  const person: EmployeeDetail = detail.data;
  const submit = async (values: EmployeeFormValues) => {
    const body = buildUpdateBody(initial, values, { mode: 'hr', showAdminFields: adminFields });
    if (Object.keys(body).length === 0) {
      toast({ message: 'Nothing to save. No changes were made.', tone: 'info' });
      goBack();
      return;
    }
    let saved: Awaited<ReturnType<typeof updateEmployee>>;
    try {
      saved = await updateEmployee(person.id, body, retry.keyFor(body));
    } catch (error) {
      // A final refusal (a 422, a 409) must not be replayed for the next press; a lost answer keeps its key.
      retry.settle(error);
      throw error;
    }
    retry.done();
    client.setQueryData(employeeKeys.detail(person.id), { data: saved, meta: {} });
    refreshEmployees(client);
    toast({ message: 'Changes saved', tone: 'success' });
    goBack();
  };

  return frame(
    <EmployeeForm
      mode="hr"
      intent="edit"
      showAdminFields={adminFields}
      options={options.data}
      initialValues={initial}
      onSubmit={submit}
      disabled={!online}
    />,
  );
}
