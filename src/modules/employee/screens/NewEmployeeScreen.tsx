import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ErrorState, ForbiddenState, NavBar, OfflineBanner, Screen, SkeletonRow, toast, type ErrorLike } from '@/ui';

import { createEmployee } from '../api';
import { EmployeeForm } from '../components/EmployeeForm';
import { FormScroll } from '../components/FormScroll';
import { useBlockScreenCapture, useEmployeeOptions } from '../hooks';
import { refreshEmployees, useGoBack } from '../navigation';
import { useRetryKey } from '../retryKey';
import { buildCreateBody, type EmployeeFormValues } from '../schemas';

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/**
 * `/m/employee/new` (EMP-04): adds a person. The form checks what it can before anything is sent, asks the server whether
 * the staff ID, email and phone number are free as each field is left, and shows the server's 422 messages under the fields.
 * It needs a connection. When the person has been added, their profile opens in place of this screen.
 */
export function NewEmployeeScreen() {
  useBlockScreenCapture();
  const client = useQueryClient();
  const router = useRouter();
  const goBack = useGoBack();
  const online = useIsOnline();
  const hr = useCan('employee.hr');
  const options = useEmployeeOptions(hr);
  const retry = useRetryKey();

  const frame = (children: React.ReactNode) => (
    <Screen scroll="list" testID="employee-new-screen" navBar={<NavBar title="New employee" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
      <FormScroll>
        {!online ? <OfflineBanner status="offline" /> : null}
        {children}
      </FormScroll>
    </Screen>
  );

  if (!hr || (options.isError && statusOf(options.error) === 403)) return frame(<ForbiddenState testID="employee-forbidden" />);
  if (options.isError && !options.data) {
    return frame(
      <ErrorState
        testID="employee-new-error"
        title="Couldn't load the form"
        error={options.error as ErrorLike}
        onRetry={() => void options.refetch()}
        retrying={options.isRefetching}
      />,
    );
  }
  if (!options.data) return frame(<SkeletonRow testID="employee-new-skeleton" count={5} leading="none" lines={1} card />);

  const flagKeys = options.data.flags.map((flag) => flag.key);
  const submit = async (values: EmployeeFormValues) => {
    const body = buildCreateBody(values, { mode: 'hr', flagKeys });
    let created: Awaited<ReturnType<typeof createEmployee>>;
    try {
      created = await createEmployee(body, retry.keyFor(body));
    } catch (error) {
      // A final refusal (a 422, a 409) must not be replayed for the next press; a lost answer keeps its key.
      retry.settle(error);
      throw error;
    }
    retry.done();
    refreshEmployees(client);
    toast({ message: 'Employee added', tone: 'success' });
    router.replace(`/m/employee/${created.id}` as never);
  };

  return frame(<EmployeeForm mode="hr" intent="create" showAdminFields options={options.data} onSubmit={submit} disabled={!online} />);
}
