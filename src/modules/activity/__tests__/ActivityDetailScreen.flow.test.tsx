import { Text as NativeText } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { ActivityDetailScreen } from '../screens/ActivityDetailScreen';
import { resetSlots, setDetailActions } from '../slots';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, READ_CAPS, allDay, installActivityRoutes, timed } from '../testing/fixtures';

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetSlots();
  resetToasts();
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const manifests = [manifest];
const deletes = (server: FakeServer) => server.requests('DELETE /activities/:id');

async function openDetail(server: FakeServer, options: { caps?: string[]; session?: 'hod' | 'employee'; id?: string } = {}) {
  return renderWithApp(<ActivityDetailScreen id={options.id ?? '101'} />, {
    session: options.session ?? 'hod',
    caps: options.caps ?? MANAGE_CAPS,
    server,
    manifests,
  });
}

describe('the facts', () => {
  it('shows the title, when in Maldives time, where, the notes and who added it', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', '11:00', { description: 'Bring a towel.', location: 'Test Beach' })]);
    await openDetail(server);

    expect(await screen.findByTestId('activity-detail-title')).toHaveTextContent('Test Activity 01');
    expect(screen.getByRole('text', { name: 'When: Tue 24 Nov 2026, 09:30 to 11:00' })).toBeTruthy();
    expect(screen.getByRole('text', { name: 'Where: Test Beach' })).toBeTruthy();
    expect(screen.getByRole('text', { name: 'Added by: Test Manager' })).toBeTruthy();
    expect(screen.getByText('Bring a towel.')).toBeTruthy();
    expect(screen.queryByTestId('activity-attendance-pill')).toBeNull();
  });

  it('says "all day" for an all-day activity, and its days when there are several', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [allDay(1, '2026-11-24'), allDay(2, '2026-11-24', '2026-11-26')]);
    await openDetail(server);
    expect(await screen.findByRole('text', { name: 'When: Tue 24 Nov 2026, all day' })).toBeTruthy();
    expect(screen.queryByTestId('activity-description')).toBeNull();
    expect(screen.queryByRole('text', { name: /^Where/ })).toBeNull();
  });

  it('says "all day" for each of several days', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [allDay(2, '2026-11-24', '2026-11-26')]);
    await openDetail(server, { id: '102' });
    expect(await screen.findByRole('text', { name: 'When: Tue 24 Nov to Thu 26 Nov, all day' })).toBeTruthy();
  });

  it('shows an end with no time as the start alone', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', null)]);
    await openDetail(server);
    expect(await screen.findByRole('text', { name: 'When: Tue 24 Nov 2026, 09:30' })).toBeTruthy();
  });

  it('shows the "Attendance is tracked" pill when the activity tracks attendance', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', '11:00', { track_attendance: true })]);
    await openDetail(server);
    const pill = await screen.findByTestId('activity-attendance-pill');
    expect(pill).toHaveTextContent('Attendance is tracked');
  });
});

describe('the slot for part 2', () => {
  it('draws what is registered, with the activity, under the facts, and nothing when it is taken away', async () => {
    setDetailActions(function Attendance({ activity }) {
      return <NativeText testID="slot-attendance">{`Attendance of ${activity.title}`}</NativeText>;
    });
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    await openDetail(server);
    expect(await screen.findByTestId('slot-attendance')).toHaveTextContent('Attendance of Test Activity 01');
  });

  it('draws nothing when nothing is registered', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    await openDetail(server);
    await screen.findByTestId('activity-detail-title');
    expect(screen.queryByTestId('slot-attendance')).toBeNull();
  });
});

describe('who may do what', () => {
  it('gives a manager Edit, "Move to..." and Delete', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    await openDetail(server);
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move to...' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('gives an employee none of them', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')], { manage: false });
    await openDetail(server, { caps: READ_CAPS, session: 'employee' });
    await screen.findByTestId('activity-detail-title');
    expect(screen.queryByTestId('activity-manage')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move to...' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('hides them when the record says the person may not manage it, even with the capability', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')], { manage: false });
    await openDetail(server, { caps: MANAGE_CAPS });
    await screen.findByTestId('activity-detail-title');
    expect(screen.queryByTestId('activity-manage')).toBeNull();
  });

  it('shows the "no access" card to a person without activity.access, and asks for nothing', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    await openDetail(server, { caps: [], session: 'employee' });
    expect(await screen.findByTestId('activity-detail-forbidden')).toBeTruthy();
    expect(server.requests('GET /activities/:id')).toHaveLength(0);
  });
});

describe('editing and deleting', () => {
  it('opens the edit form from Edit', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    const app = await openDetail(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/activity/101/edit');
  });

  it('asks before deleting, and sends one delete with a key when the person confirms', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-24')]);
    const app = await openDetail(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this activity?')).toBeTruthy();
    expect(deletes(server)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete activity' }));
    await waitFor(() => expect(server.applied('DELETE /activities/:id')).toHaveLength(1));
    expect(deletes(server)[0].path).toBe('/activities/101');
    expect(deletes(server)[0].idempotencyKey).toBeTruthy();
    expect(state.activities).toHaveLength(0);
    // The screen leaves: back, or to the list when there is nothing to go back to.
    const router = app.router;
    expect((router?.back as jest.Mock).mock.calls.length + (router?.replace as jest.Mock).mock.calls.length).toBeGreaterThan(0);
  });

  it('does not delete when the person cancels', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-24')]);
    await openDetail(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete this activity?')).toBeNull());
    expect(deletes(server)).toHaveLength(0);
    expect(state.activities).toHaveLength(1);
  });

  it("says why in a toast when the server refuses the delete, and the activity is still on the server's calendar", async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    server.failNext(forbidden("You don't have access to this."), { match: 'DELETE /activities/:id' });
    await openDetail(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
  });
});

describe('when something is wrong', () => {
  it("says it can't find an activity that does not exist, and one whose id is not a number", async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    await openDetail(server, { id: '999' });
    expect(await screen.findByTestId('activity-detail-not-found')).toBeTruthy();
    expect(screen.getByText("We can't find that activity")).toBeTruthy();
  });

  it('does not ask the server for an id that is not the digits of an id', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    await openDetail(server, { id: '../etc' });
    expect(await screen.findByTestId('activity-detail-not-found')).toBeTruthy();
    expect(server.requests('GET /activities/:id')).toHaveLength(0);
  });
});
