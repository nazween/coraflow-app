import React, { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, NavBar, OfflineBanner, Screen, toast } from '@/ui';

import {
  EmployeeForm,
  FormScroll,
  buildCreateBody,
  parseEmployeeOptions,
  refreshEmployees,
  useBlockScreenCapture,
  useGoBack,
  useRetryKey,
  type EmployeeFormValues,
} from '../../shared';
import { createHodEmployee } from '../api';
import { HOD_HOME, hodProfileRoute } from '../routes';

/**
 * `/m/employee/hod/new` (EMP-12): adds a person to the head of department's own department. The form has the personal fields
 * and the position and nothing else: the server puts the person in the department as an Employee, Active, with every
 * permission switch off, and refuses a department, role, status or switch in the body. It needs a connection. The server's
 * 422 messages (a staff ID, email or phone number already in use) appear under the fields. When the person has been added,
 * their profile opens in place of this screen.
 */
export function HodNewScreen() {
  useBlockScreenCapture();
  const client = useQueryClient();
  const router = useRouter();
  const goBack = useGoBack(HOD_HOME);
  const online = useIsOnline();
  const hod = useCan('employee.hod');
  const retry = useRetryKey();
  // A head of department has no pick lists to load (those are HR's route): the form needs only the staff-ID rule, and this is
  // the website's. The server checks it again.
  const options = useMemo(() => parseEmployeeOptions({}), []);

  const frame = (children: React.ReactNode) => (
    <Screen
      scroll="list"
      testID="hod-new-screen"
      navBar={<NavBar title="New employee" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <FormScroll>
        {!online ? <OfflineBanner status="offline" /> : null}
        {children}
      </FormScroll>
    </Screen>
  );

  if (!hod) return frame(<ForbiddenState testID="hod-forbidden" />);

  const submit = async (values: EmployeeFormValues) => {
    const body = buildCreateBody(values, { mode: 'hod' });
    let created: Awaited<ReturnType<typeof createHodEmployee>>;
    try {
      created = await createHodEmployee(body, retry.keyFor(body));
    } catch (error) {
      // A final refusal (a 422, a 409) must not be replayed for the next press; a lost answer keeps its key.
      retry.settle(error);
      throw error;
    }
    retry.done();
    refreshEmployees(client);
    toast({ message: 'Employee added', tone: 'success' });
    router.replace(hodProfileRoute(created.id) as never);
  };

  return frame(<EmployeeForm mode="hod" intent="create" options={options} onSubmit={submit} disabled={!online} />);
}
