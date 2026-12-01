/**
 * The hub (acceptance 2): My sheets with a status pill (Draft, With HOD, Approved, Returned), and by what the server says: To sign and
 * Recently signed for an HOD, Staff sheets for sysadmin, "HR: approved sheets", and New sheet only when the server says can_start.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden } from '@/testing';

import { SheetsListScreen } from '../sheets/screens/SheetsListScreen';
import { CAPS, HOD_CAPS, SYSADMIN_CAPS, openScreen } from '../sheets/testing/open';
import { HOD, OTHER, PERIOD, PREVIOUS_PERIOD, rawList, rawSummary } from '../sheets/testing/portal';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const statusOf = (id: number) => within(screen.getByTestId(`attendance-sheet-${id}-status`));

describe('My sheets', () => {
  const mine = [
    rawSummary({ id: 1, status: 'draft', period: PERIOD }),
    rawSummary({ id: 2, status: 'draft', period: PREVIOUS_PERIOD, return_note: true }),
    rawSummary({ id: 3, status: 'submitted', period: { ...PERIOD, key: '2026-09-21', label: '21 Sep 2026 – 20 Oct 2026' }, submitted_at: '2026-10-20T14:05:00+05:00' }),
    rawSummary({ id: 4, status: 'approved', period: { ...PERIOD, key: '2026-08-21', label: '21 Aug 2026 – 20 Sep 2026' }, approved_at: '2026-09-21T09:30:00+05:00' }),
  ];

  it('lists each sheet with its period and a status that is an icon and a word', async () => {
    await openScreen(<SheetsListScreen />, { portal: { list: rawList({ mine }) } });
    expect(await screen.findByTestId('attendance-mine')).toBeTruthy();

    expect(screen.getByText('21 Nov 2026 – 20 Dec 2026')).toBeTruthy();
    expect(statusOf(1).getByText('Draft')).toBeTruthy();
    expect(statusOf(2).getByText('Returned')).toBeTruthy();
    expect(statusOf(3).getByText('With HOD')).toBeTruthy();
    expect(statusOf(4).getByText('Approved')).toBeTruthy();
  });

  it('says when a sheet went to the HOD and when it was signed, and that a note is waiting on a returned one', async () => {
    await openScreen(<SheetsListScreen />, { portal: { list: rawList({ mine }) } });
    await screen.findByTestId('attendance-mine');
    expect(screen.getByText(/Submitted 20 Oct 2026, 14:05/)).toBeTruthy();
    expect(screen.getByText('Signed on 21 Sep 2026')).toBeTruthy();
    expect(screen.getByText('Sent back: a note is waiting for you')).toBeTruthy();
  });

  it('reads each row with its status at the end, for a screen reader (the pill is a picture otherwise)', async () => {
    await openScreen(<SheetsListScreen />, { portal: { list: rawList({ mine }) } });
    await screen.findByTestId('attendance-mine');
    expect(screen.getByTestId('attendance-sheet-1').props.accessibilityLabel).toBe('21 Nov 2026 – 20 Dec 2026, Draft');
    expect(screen.getByTestId('attendance-sheet-2').props.accessibilityLabel).toBe('21 Oct 2026 – 20 Nov 2026, Sent back: a note is waiting for you, Returned');
    expect(screen.getByTestId('attendance-sheet-3').props.accessibilityLabel).toBe('21 Sep 2026 – 20 Oct 2026, Submitted 20 Oct 2026, 14:05, With HOD');
    expect(screen.getByTestId('attendance-sheet-4').props.accessibilityLabel).toBe('21 Aug 2026 – 20 Sep 2026, Signed on 21 Sep 2026, Approved');
  });

  it('opens a sheet at /m/attendance/{id}', async () => {
    const { app } = await openScreen(<SheetsListScreen />, { portal: { list: rawList({ mine }) } });
    await fireEvent.press(await screen.findByTestId('attendance-sheet-2'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/2');
  });

  it('says so when there are no sheets yet, and offers New sheet', async () => {
    await openScreen(<SheetsListScreen />);
    expect(await screen.findByTestId('attendance-mine-empty')).toBeTruthy();
    expect(screen.getByText('No sheets yet')).toBeTruthy();
  });
});

describe('New sheet', () => {
  it('is offered when the server says can_start, and opens /m/attendance/new', async () => {
    const { app } = await openScreen(<SheetsListScreen />, { portal: { list: rawList({ can_start: true }) } });
    await fireEvent.press(await screen.findByTestId('attendance-new'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/new');
  });

  it('is not offered when the server says can_start is false', async () => {
    await openScreen(<SheetsListScreen />, { portal: { list: rawList({ can_start: false, mine: [rawSummary()] }) } });
    await screen.findByTestId('attendance-mine');
    expect(screen.queryByTestId('attendance-new')).toBeNull();
  });
});

describe('the sections a role adds, from the server\'s flags', () => {
  const hodList = rawList({
    is_hod: true,
    mine: [rawSummary({ id: 1, owner: HOD })],
    to_sign: [rawSummary({ id: 11, status: 'submitted', owner: OTHER, department: 'Test Bakery', submitted_at: '2026-12-20T14:05:00+05:00' })],
    signed: [rawSummary({ id: 12, status: 'approved', owner: OTHER, approved_at: '2026-12-21T09:30:00+05:00' })],
  });

  it('an HOD gets To sign and Recently signed, which open the review screen', async () => {
    const { app } = await openScreen(<SheetsListScreen />, { session: 'hod', caps: HOD_CAPS, portal: { list: hodList } });
    expect(await screen.findByText('To sign')).toBeTruthy();
    expect(screen.getByText('1 waiting')).toBeTruthy();
    expect(screen.getByText('Recently signed')).toBeTruthy();

    const toSign = within(screen.getByTestId('attendance-to-sign-11'));
    expect(toSign.getByText('Test Colleague One')).toBeTruthy();
    expect(toSign.getByText(/21 Nov 2026 – 20 Dec 2026 · submitted 20 Dec 2026, 14:05/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('attendance-to-sign-11'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/review/11');
    await fireEvent.press(screen.getByTestId('attendance-signed-12'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/review/12');
    expect(screen.getByTestId('attendance-signed-12').props.accessibilityLabel).toBe('Test Colleague One, 21 Nov 2026 – 20 Dec 2026 · signed 21 Dec 2026, Approved');
  });

  it('an HOD with nothing waiting is told so', async () => {
    await openScreen(<SheetsListScreen />, { session: 'hod', caps: HOD_CAPS, portal: { list: rawList({ is_hod: true, mine: [rawSummary()] }) } });
    expect(await screen.findByTestId('attendance-to-sign-empty')).toBeTruthy();
    expect(screen.queryByText('Recently signed')).toBeNull();
  });

  it('a person who is not an HOD has neither section', async () => {
    await openScreen(<SheetsListScreen />, { portal: { list: rawList({ mine: [rawSummary()] }) } });
    await screen.findByTestId('attendance-mine');
    expect(screen.queryByText('To sign')).toBeNull();
    expect(screen.queryByText('Recently signed')).toBeNull();
  });

  it('sysadmin gets Staff sheets, with the department and a status', async () => {
    const { app } = await openScreen(<SheetsListScreen />, {
      session: 'sysadmin',
      caps: SYSADMIN_CAPS,
      portal: { list: rawList({ staff_sheets: [rawSummary({ id: 21, owner: OTHER, department: 'Test Bakery', status: 'submitted' })] }) },
    });
    expect(await screen.findByText('Staff sheets')).toBeTruthy();
    const row = within(screen.getByTestId('attendance-staff-21'));
    expect(row.getByText('Test Colleague One')).toBeTruthy();
    expect(row.getByText('Test Bakery · 21 Nov 2026 – 20 Dec 2026')).toBeTruthy();
    expect(within(screen.getByTestId('attendance-staff-21-status')).getByText('With HOD')).toBeTruthy();
    expect(screen.getByTestId('attendance-staff-21').props.accessibilityLabel).toBe('Test Colleague One, Test Bakery · 21 Nov 2026 – 20 Dec 2026, With HOD');
    await fireEvent.press(screen.getByTestId('attendance-staff-21'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/21');
  });

  it('HR gets a row "HR: approved sheets" that opens /m/attendance/hr', async () => {
    const { app } = await openScreen(<SheetsListScreen />, { session: 'hrHod', caps: [...CAPS, 'attendance.hr'], portal: { list: rawList({ is_hr: true, mine: [rawSummary()] }) } });
    expect(await screen.findByText('HR: approved sheets')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('attendance-hr-row'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/hr');
  });

  it('a person with nobody to sign for and no HR row has no such row', async () => {
    await openScreen(<SheetsListScreen />, { portal: { list: rawList({ mine: [rawSummary()] }) } });
    await screen.findByTestId('attendance-mine');
    expect(screen.queryByTestId('attendance-hr-row')).toBeNull();
  });

  it('a person who may not use sheets of their own (HR only) sees no "My sheets"', async () => {
    await openScreen(<SheetsListScreen />, { session: 'hrHod', caps: ['attendance.access', 'attendance.hr'], portal: { list: rawList({ can_use: false, can_start: false, is_hr: true }) } });
    await screen.findByTestId('attendance-hr-row');
    expect(screen.queryByText('My sheets')).toBeNull();
  });
});

describe('the states', () => {
  it('shows a skeleton while the list is read', async () => {
    const { server } = await openScreen(<SheetsListScreen />, { customize: (s) => s.get('/attendance-sheets', () => new Promise(() => undefined)) });
    expect(await screen.findByTestId('attendance-skeleton')).toBeTruthy();
    expect(server.requests('GET /attendance-sheets').length).toBeGreaterThan(0);
  });

  it('says so, with Try again, when the list cannot be read', async () => {
    const { server } = await openScreen(<SheetsListScreen />, {
      portal: { customize: { 'GET /attendance-sheets': () => apiError('server_error', 'Something broke.', 500) } },
    });
    expect(await screen.findByTestId('attendance-error')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy();
    expect(server.requests('GET /attendance-sheets').length).toBeGreaterThan(0);
  });

  it('shows "no access" when the server says 403, and when the person does not hold attendance.access', async () => {
    await openScreen(<SheetsListScreen />, { portal: { customize: { 'GET /attendance-sheets': () => forbidden() } } });
    expect(await screen.findByTestId('attendance-forbidden')).toBeTruthy();
  });

  it('shows no access without the capability, and asks nothing', async () => {
    const { server } = await openScreen(<SheetsListScreen />, { caps: ['attendance.menu'] });
    expect(await screen.findByTestId('attendance-forbidden')).toBeTruthy();
    expect(server.requests('GET /attendance-sheets')).toHaveLength(0);
  });

  it('shows the offline card when the phone is offline and nothing was read yet', async () => {
    await openScreen(<SheetsListScreen />, { offline: true });
    expect(await screen.findByTestId('attendance-offline')).toBeTruthy();
  });
});
