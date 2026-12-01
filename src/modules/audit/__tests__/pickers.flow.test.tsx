/**
 * The people of CoraAudit (acceptance 9): useAuditUsers() and useAllEmployees() kept for 10 minutes, and an AuditPersonPicker built on the
 * workflow kit's StaffPicker.
 */
import React, { useState } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { ok } from '@/testing';

import { AuditPersonPicker, PEOPLE_STALE_MS, searchPeople, toAuditPerson, useAllEmployees, useAuditUsers, type AuditPerson, type AuditPersonSource } from '../core/pickers';
import { openScreen, type OpenOptions } from '../core/testing/open';
import { TEST_META, rawUser } from '../core/testing/portal';
import { auditKeys } from '../keys';

configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const people = (): OpenOptions['portal'] => ({
  users: [rawUser(7, { name: 'Test Inspector', department: 'Quality' }), rawUser(8, { name: 'Test Manager', department: 'Front Office', position: 'Manager', audit_role: 'manager' })],
  employees: [
    { id: 7, name: 'Test Inspector', department: 'Quality' },
    { id: 8, name: 'Test Manager', department: 'Front Office' },
    { id: 9, name: 'Test Cook', department: 'Kitchen' },
    { id: 10, name: 'Another Person', department: 'Kitchen' },
  ],
});

function Lists() {
  const users = useAuditUsers();
  const employees = useAllEmployees();
  return (
    <>
      <Text testID="users">{users.data ? users.data.map((user) => `${user.id}:${user.user_id}:${user.name}`).join('|') : 'loading'}</Text>
      <Text testID="employees">{employees.data ? employees.data.map((employee) => `${employee.id}:${employee.name}`).join('|') : 'loading'}</Text>
    </>
  );
}

describe('the two lists', () => {
  it('read get_users and get_all_employees and hand out the lists themselves', async () => {
    const { server } = await openScreen(<Lists />, { portal: people() });
    await waitFor(() => expect(screen.getByTestId('users').props.children).toBe('7:TEST0007:Test Inspector|8:TEST0008:Test Manager'));
    expect(screen.getByTestId('employees').props.children).toBe('7:Test Inspector|8:Test Manager|9:Test Cook|10:Another Person');
    expect(server.requests('GET /audit/read/get_users')).toHaveLength(1);
    expect(server.requests('GET /audit/read/get_all_employees')).toHaveLength(1);
  });

  it('keep each list for 10 minutes, and never write it to disk', async () => {
    const { app } = await openScreen(<Lists />, { portal: people() });
    await waitFor(() => expect(screen.getByTestId('users').props.children).not.toBe('loading'));
    expect(PEOPLE_STALE_MS).toBe(10 * 60 * 1000);
    for (const key of [auditKeys.users(), auditKeys.employees()]) {
      const query = app.client.getQueryCache().find({ queryKey: key });
      expect(query?.observers[0].options.staleTime).toBe(10 * 60 * 1000);
      expect(query?.meta).toMatchObject({ persist: false });
    }
  });

  it('are not read again by a second screen that asks within the time', async () => {
    function Twice() {
      const [second, setSecond] = useState(false);
      return (
        <>
          <Lists />
          <Text testID="more" onPress={() => setSecond(true)}>
            more
          </Text>
          {second ? <Lists /> : null}
        </>
      );
    }
    const { server } = await openScreen(<Twice />, { portal: people() });
    await waitFor(() => expect(screen.getByTestId('users').props.children).not.toBe('loading'));
    await fireEvent.press(screen.getByTestId('more'));
    await waitFor(() => expect(screen.getAllByTestId('users')).toHaveLength(2));
    expect(server.requests('GET /audit/read/get_users')).toHaveLength(1);
    expect(server.requests('GET /audit/read/get_all_employees')).toHaveLength(1);
  });

  // The picker reads a list itself (fetchQuery in loadPeople), not through the hooks above, so it has to say the same about the disk.
  it('keep the employees off the disk when only the picker read the list', async () => {
    const { app } = await openScreen(<Picker />, { portal: people() });
    await screen.findByTestId('picker-row-9');
    expect(app.client.getQueryCache().find({ queryKey: auditKeys.employees() })?.meta).toMatchObject({ persist: false });
  });

  it('keep the audit users off the disk when only the picker read the list', async () => {
    const { app } = await openScreen(<Picker source="users" />, { portal: people() });
    await screen.findByTestId('picker-row-TEST0008');
    expect(app.client.getQueryCache().find({ queryKey: auditKeys.users() })?.meta).toMatchObject({ persist: false });
  });

  it('keep a list off the disk when the picker reads it again after another screen did', async () => {
    function ListsThenPicker() {
      const [step, setStep] = useState<'lists' | 'nothing' | 'picker'>('lists');
      return (
        <>
          {step === 'lists' ? <Lists /> : null}
          {step === 'picker' ? <Picker /> : null}
          <Text testID="next" onPress={() => setStep(step === 'lists' ? 'nothing' : 'picker')}>
            next
          </Text>
        </>
      );
    }
    const { app, server } = await openScreen(<ListsThenPicker />, { portal: people() });
    await waitFor(() => expect(screen.getByTestId('employees').props.children).not.toBe('loading'));
    // The list leaves the screen, and a change notice then marks it out of date (nothing on screen reads it again).
    await fireEvent.press(screen.getByTestId('next'));
    await app.client.invalidateQueries({ queryKey: auditKeys.employees(), refetchType: 'none' });
    // The picker finds the list out of date and reads it again with its own options, which must say the same about the disk as the hook's did.
    await fireEvent.press(screen.getByTestId('next'));
    await screen.findByTestId('picker-row-9');
    await waitFor(() => expect(server.requests('GET /audit/read/get_all_employees')).toHaveLength(2));
    expect(app.client.getQueryCache().find({ queryKey: auditKeys.employees() })?.meta).toMatchObject({ persist: false });
  });
});

describe('searchPeople', () => {
  const list = [
    { id: 1, staff_id: 'TEST0001', name: 'Test Cook', department: 'Kitchen', position: 'Chef' },
    { id: 2, staff_id: 'TEST0002', name: 'Another Person', department: 'Front Office', position: null },
  ];
  it('matches name, department, position and staff ID, without regard to case', () => {
    expect(searchPeople(list, 'COOK').map((p) => p.id)).toEqual([1]);
    expect(searchPeople(list, 'front').map((p) => p.id)).toEqual([2]);
    expect(searchPeople(list, 'chef').map((p) => p.id)).toEqual([1]);
    expect(searchPeople(list, 'test0002').map((p) => p.id)).toEqual([2]);
    expect(searchPeople(list, '  ').map((p) => p.id)).toEqual([1, 2]);
    expect(searchPeople(list, 'nobody')).toEqual([]);
  });

  it('offers at most 50 people', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, staff_id: String(i + 1), name: `Person ${i + 1}`, department: null, position: null }));
    expect(searchPeople(many, '')).toHaveLength(50);
  });
});

function Picker({ source, mode = 'single', exclude, selected, onPick, onDone }: { source?: AuditPersonSource; mode?: 'single' | 'multi'; exclude?: number[]; selected?: AuditPerson[]; onPick?: (p: AuditPerson) => void; onDone?: (p: AuditPerson[]) => void }) {
  const [visible, setVisible] = useState(true);
  return (
    <AuditPersonPicker testID="picker" visible={visible} onClose={() => setVisible(false)} source={source} mode={mode} excludeIds={exclude} selected={selected} onPick={onPick} onDone={onDone} title="Assign to" />
  );
}

describe('AuditPersonPicker', () => {
  it('opens with everybody (the employees list), sorted by name, and no call to the server per keystroke', async () => {
    const { server } = await openScreen(<Picker />, { portal: people() });
    expect(await screen.findByTestId('picker-row-9')).toBeTruthy();
    expect(screen.getByText('Assign to')).toBeTruthy();
    const names = within(screen.getByTestId('picker-results'))
      .getAllByRole('checkbox')
      .map((row) => row.props.accessibilityLabel as string);
    expect(names[0]).toMatch(/^Another Person/);
    await fireEvent.changeText(screen.getByTestId('picker-search'), 'cook');
    expect(await screen.findByTestId('picker-row-9')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('picker-row-7')).toBeNull());
    expect(server.requests('GET /audit/read/get_all_employees')).toHaveLength(1);
  });

  it('hands back the person it picked, with their users.id, and closes', async () => {
    const onPick = jest.fn();
    await openScreen(<Picker onPick={onPick} />, { portal: people() });
    await fireEvent.press(await screen.findByTestId('picker-row-9'));
    expect(onPick).toHaveBeenCalledWith({ id: 9, name: 'Test Cook', department: 'Kitchen', position: null, staffId: null });
    await waitFor(() => expect(screen.queryByTestId('picker-search')).toBeNull());
  });

  it('can search the people with an audit role instead, who have a staff ID', async () => {
    const onPick = jest.fn();
    await openScreen(<Picker source="users" onPick={onPick} />, { portal: people() });
    expect(await screen.findByTestId('picker-row-TEST0008')).toBeTruthy();
    expect(screen.queryByTestId('picker-row-9')).toBeNull();
    await fireEvent.press(screen.getByTestId('picker-row-TEST0008'));
    expect(onPick).toHaveBeenCalledWith({ id: 8, name: 'Test Manager', department: 'Front Office', position: 'Manager', staffId: 'TEST0008' });
  });

  it('does not offer the people it is told to leave out', async () => {
    await openScreen(<Picker exclude={[7, 9]} />, { portal: people() });
    expect(await screen.findByTestId('picker-row-8')).toBeTruthy();
    expect(screen.getByTestId('picker-row-10')).toBeTruthy();
    expect(screen.queryByTestId('picker-row-7')).toBeNull();
    expect(screen.queryByTestId('picker-row-9')).toBeNull();
  });

  it('chooses several people in multi mode and hands them back with Done', async () => {
    const onDone = jest.fn();
    await openScreen(<Picker mode="multi" onDone={onDone} />, { portal: people() });
    await fireEvent.press(await screen.findByTestId('picker-row-9'));
    await fireEvent.press(screen.getByTestId('picker-row-10'));
    await fireEvent.press(screen.getByTestId('picker-done'));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone.mock.calls[0][0].map((person: AuditPerson) => person.id).sort()).toEqual([10, 9]);
  });

  it('shows the people it is given as chosen when it opens', async () => {
    await openScreen(<Picker mode="multi" selected={[{ id: 9, name: 'Test Cook', department: 'Kitchen', position: null, staffId: null }]} />, { portal: people() });
    const row = await screen.findByTestId('picker-row-9');
    expect(row.props.accessibilityState).toMatchObject({ checked: true });
  });

  // The picker aborts the first search as it starts the next; the second joins the read still on its way and must not fail with it.
  it('finds people typed for while the first read of the list is still on its way', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { server } = await openScreen(<Picker />, {
      portal: people(),
      customize: (_server, portal) => {
        const employees = portal.employees;
        portal.overrides['read:get_all_employees'] = async () => {
          await gate;
          return ok({ employees }, TEST_META);
        };
      },
    });
    await fireEvent.changeText(await screen.findByTestId('picker-search'), 'cook');
    // Past the 300 ms quiet time, so the second search has started and joined the held read.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    release();
    expect(await screen.findByTestId('picker-row-9')).toBeTruthy();
    expect(screen.queryByTestId('picker-error')).toBeNull();
    expect(screen.queryByTestId('picker-row-7')).toBeNull();
    expect(server.requests('GET /audit/read/get_all_employees')).toHaveLength(1);
  });

  it('says it could not search when the list cannot be read, and offers Try again', async () => {
    const { server } = await openScreen(<Picker />, {
      portal: people(),
      customize: (s) => {
        s.failNext({ status: 500, body: { error: { code: 'server_error', message: 'Something went wrong.' } }, headers: {} } as never, { match: 'GET /audit/read/get_all_employees', times: 6 });
      },
    });
    const error = await screen.findByTestId('picker-error', undefined, { timeout: 20000 });
    server.clearFailures();
    await fireEvent.press(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('picker-row-9')).toBeTruthy();
  });
});

describe('toAuditPerson', () => {
  it('knows a real staff ID from the users.id used in its place', () => {
    expect(toAuditPerson({ id: 9, staff_id: '9', name: 'A', department: 'D' })).toEqual({ id: 9, name: 'A', department: 'D', position: null, staffId: null });
    expect(toAuditPerson({ id: 9, staff_id: 'TEST0009', name: 'A', department: null })).toEqual({ id: 9, name: 'A', department: null, position: null, staffId: 'TEST0009' });
    expect(toAuditPerson({ id: 9, staff_id: '9', name: 'A' }, 'users').staffId).toBe('9');
  });
});
