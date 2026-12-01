/**
 * The Inbox section "Attendance sheets" (acceptance 10): the sheets to sign (name, period, submitted time), a row opens
 * /m/attendance/review/[id], "See all" opens the hub.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError } from '@/testing';

import { INBOX_EMPTY_TITLE, INBOX_ERROR_TITLE, InboxSection } from '../inbox';
import { HOD_CAPS, openScreen } from '../sheets/testing/open';
import { OTHER, rawList, rawSummary } from '../sheets/testing/portal';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const toSign = (id: number, name: string, at: string) =>
  rawSummary({ id, status: 'submitted', owner: { ...OTHER, name }, department: 'Test Bakery', submitted_at: at });

describe('the Attendance sheets section', () => {
  it('lists the sheets to sign with the name, the period and when each was submitted', async () => {
    await openScreen(<InboxSection />, {
      session: 'hod',
      caps: HOD_CAPS,
      portal: {
        list: rawList({
          is_hod: true,
          to_sign: [toSign(11, 'Test Colleague One', '2026-12-20T14:05:00+05:00'), toSign(12, 'Test Colleague Two', '2026-12-21T08:30:00+05:00')],
        }),
      },
    });
    expect(await screen.findByTestId('attendance-inbox')).toBeTruthy();
    const first = within(screen.getByTestId('attendance-inbox-row-11'));
    expect(first.getByText('Test Colleague One')).toBeTruthy();
    expect(first.getByText('21 Nov 2026 – 20 Dec 2026 · submitted 20 Dec 2026, 14:05')).toBeTruthy();
    expect(within(screen.getByTestId('attendance-inbox-row-12')).getByText(/submitted 21 Dec 2026, 08:30/)).toBeTruthy();
  });

  it('opens the review screen of a sheet', async () => {
    const { app } = await openScreen(<InboxSection />, {
      session: 'hod',
      caps: HOD_CAPS,
      portal: { list: rawList({ is_hod: true, to_sign: [toSign(11, 'Test Colleague One', '2026-12-20T14:05:00+05:00')] }) },
    });
    await fireEvent.press(await screen.findByTestId('attendance-inbox-row-11'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/review/11');
  });

  it('shows only the first three, and "See all" opens the hub', async () => {
    const { app } = await openScreen(<InboxSection />, {
      session: 'hod',
      caps: HOD_CAPS,
      portal: { list: rawList({ is_hod: true, to_sign: [11, 12, 13, 14, 15].map((id) => toSign(id, `Test Person ${id}`, '2026-12-20T14:05:00+05:00')) }) },
    });
    await screen.findByTestId('attendance-inbox');
    expect(screen.getAllByTestId(/^attendance-inbox-row-/)).toHaveLength(3);
    await fireEvent.press(screen.getByTestId('attendance-inbox-see-all'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance');
  });

  it('says all is caught up when nothing waits', async () => {
    await openScreen(<InboxSection />, { session: 'hod', caps: HOD_CAPS, portal: { list: rawList({ is_hod: true }) } });
    expect(await screen.findByTestId('attendance-inbox-empty')).toBeTruthy();
    expect(screen.getByText(INBOX_EMPTY_TITLE)).toBeTruthy();
  });

  it('says so, with Try again, when the list cannot be read', async () => {
    await openScreen(<InboxSection />, {
      session: 'hod',
      caps: HOD_CAPS,
      portal: { customize: { 'GET /attendance-sheets': () => apiError('server_error', 'Something broke.', 500) } },
    });
    expect(await screen.findByTestId('attendance-inbox-error')).toBeTruthy();
    expect(screen.getByText(INBOX_ERROR_TITLE)).toBeTruthy();
  });

  it('shows a skeleton while the list is read', async () => {
    await openScreen(<InboxSection />, {
      session: 'hod',
      caps: HOD_CAPS,
      customize: (server) => server.get('/attendance-sheets', () => new Promise(() => undefined)),
    });
    expect(await screen.findByTestId('attendance-inbox-skeleton')).toBeTruthy();
  });
});
