/**
 * The 5-second wait is one exported constant, and 0 sends at once (acceptance 3): with `WIFI_UNDO_MS` at 0 the approval goes to the
 * server without waiting, and the toast has no Undo button (there is nothing to take back).
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { resetToasts } from '@/ui/overlays/toast';

import { resetDecisions } from '../outbox';
import { openApprover } from '../testing/open';

jest.mock('../../copy', () => ({ copyText: jest.fn() }));
jest.mock('../constants', () => ({ ...jest.requireActual('../constants'), WIFI_UNDO_MS: 0 }));

const APPROVE = 'POST /wifi/device-requests/:id/approve';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
});

it('sends the approval at once, says "Approved" with no Undo, and the card is gone after the answer', async () => {
  const { app, server } = await openApprover({ start: 'requests' });
  await screen.findByTestId('wifi-requests-list');

  await fireEvent.press(screen.getByRole('button', { name: 'Approve Ali Testson, 1 to 2 devices' }));

  expect(await screen.findByText('Approved · Ali can use 2 devices')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  await waitFor(() => expect(server.applied(APPROVE)).toHaveLength(1), { timeout: 4000 });
  expect(server.requests(APPROVE)[0].path).toBe('/wifi/device-requests/11/approve');
  await waitFor(() => expect(screen.queryByTestId('wifi-request-11')).toBeNull());
  expect(await app.outbox().list({ module: 'wifi' })).toEqual([]);
});
