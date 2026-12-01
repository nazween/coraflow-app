import { fireEvent, screen, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, notFound, renderWithApp, type FakeServer } from '@/testing';

import { TrailScreen } from '../screens/TrailScreen';
import { ADMIN_CAPS, SUPER_ADMIN_CAPS, installActivityLogRoutes, trailEntry } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

function trailRequests(server: FakeServer) {
  return server.requests('GET /admin/activity-trail/:type/:id');
}

async function open(
  server: FakeServer,
  props: { type?: string; id?: string } = {},
  options: { caps?: string[]; session?: 'admin' | 'employee' } = {},
) {
  const { type = 'trip', id = '12' } = props;
  return renderWithApp(<TrailScreen type={type} id={id} />, {
    session: options.session ?? 'admin',
    caps: options.caps ?? ADMIN_CAPS,
    server,
  });
}

describe('TrailScreen', () => {
  it('shows the entries as a timeline: the trail\'s own time text, then the sentence', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { trails: { 'trip/12': [trailEntry(3), trailEntry(2), trailEntry(1)] } });
    await open(server);

    expect(await screen.findByText('Test Person 03 (TP9003) changed the trip')).toBeTruthy();
    const rows = screen.getAllByTestId(/^trail-row-/);
    expect(rows).toHaveLength(3);
    // at_label is shown as the server wrote it, not reformatted from `at`.
    expect(within(rows[0]).getByText('10 Nov 2026, 10:03:00')).toBeTruthy();
    expect(within(rows[0]).getByText('Test Person 03 (TP9003) changed the trip')).toBeTruthy();
    expect(within(rows[2]).getByText('10 Nov 2026, 10:01:00')).toBeTruthy();
    // The request names the subject.
    expect(trailRequests(server)).toHaveLength(1);
    expect(trailRequests(server)[0].path).toBe('/admin/activity-trail/trip/12');
  });

  it('names the subject under the title', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { trails: { 'event/7': [trailEntry(1)] } });
    await open(server, { type: 'event', id: '7' });
    expect(await screen.findByText('Event 7')).toBeTruthy();
  });

  it('reads the trail of an attendance sheet', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { trails: { 'attendance_sheet/42': [trailEntry(1, { text: 'A sheet was signed' })] } });
    await open(server, { type: 'attendance_sheet', id: '42' });
    expect(await screen.findByText('A sheet was signed')).toBeTruthy();
    expect(trailRequests(server)[0].path).toBe('/admin/activity-trail/attendance_sheet/42');
    expect(screen.getByText('Attendance sheet 42')).toBeTruthy();
  });

  describe('order', () => {
    it('uses at, and only at, for the order: an out of order answer is shown newest first', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { trails: { 'trip/12': [trailEntry(1), trailEntry(3), trailEntry(2)] } });
      await open(server);
      await screen.findByText('Test Person 03 (TP9003) changed the trip');
      const labels = screen.getAllByTestId(/^trail-row-/).map((row) => within(row).getAllByText(/^10 Nov 2026/)[0].props.children);
      expect(labels).toEqual(['10 Nov 2026, 10:03:00', '10 Nov 2026, 10:02:00', '10 Nov 2026, 10:01:00']);
    });

    it('accepts a null at: that line keeps its place and still shows its label', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, {
        trails: { 'trip/12': [trailEntry(1), trailEntry(2, { at: null, text: 'Unreadable moment' }), trailEntry(3)] },
      });
      await open(server);
      expect(await screen.findByText('Unreadable moment')).toBeTruthy();
      const texts = screen.getAllByTestId(/^trail-row-/).map((row) => within(row).getAllByText(/changed the trip|Unreadable/)[0].props.children);
      // The dated lines are sorted around the undated one, which stays second.
      expect(texts).toEqual(['Test Person 03 (TP9003) changed the trip', 'Unreadable moment', 'Test Person 01 (TP9001) changed the trip']);
      expect(within(screen.getByTestId('trail-row-1')).getByText('10 Nov 2026, 10:02:00')).toBeTruthy();
    });

    it('says when a line has no time text at all', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { trails: { 'trip/12': [{ at: null, at_label: '', text: 'No time on this one' }] } });
      await open(server);
      expect(await screen.findByText('No time on this one')).toBeTruthy();
      expect(screen.getByText('Time not recorded')).toBeTruthy();
    });
  });

  describe('the subject', () => {
    it.each([['task', '12'], ['Trip', '12'], ['', '12']])('shows the not found state for the type "%s" and asks the server nothing', async (type, id) => {
      const server = createFakeServer();
      installActivityLogRoutes(server);
      await open(server, { type, id });
      expect(await screen.findByTestId('trail-not-found')).toBeTruthy();
      expect(screen.getByText("We can't find that")).toBeTruthy();
      expect(trailRequests(server)).toHaveLength(0);
    });

    it.each([['0'], ['012'], ['abc'], ['1.5'], ['-1'], ['']])('shows the not found state for the id "%s"', async (id) => {
      const server = createFakeServer();
      installActivityLogRoutes(server);
      await open(server, { type: 'trip', id });
      expect(await screen.findByTestId('trail-not-found')).toBeTruthy();
      expect(trailRequests(server)).toHaveLength(0);
    });

    it('shows the not found state when the route has no parts at all', async () => {
      const server = createFakeServer();
      await renderWithApp(<TrailScreen type={undefined} id={undefined} />, { session: 'admin', caps: ADMIN_CAPS, server });
      expect(await screen.findByTestId('trail-not-found')).toBeTruthy();
    });

    it('shows the not found state when the server answers 404', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-trail/:type/:id', notFound());
      await open(server);
      expect(await screen.findByTestId('trail-not-found')).toBeTruthy();
      expect(screen.queryByText('Try again')).toBeNull();
    });

    it('leaves through Go back, to the Home tab when there is nothing under the screen', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server);
      const app = await open(server, { type: 'task' });
      await fireEvent.press(await screen.findByRole('button', { name: 'Go back' }));
      expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
    });
  });

  describe('who gets the trail', () => {
    it('shows the forbidden state when the server answers 403', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-trail/:type/:id', forbidden());
      await open(server);
      expect(await screen.findByTestId('trail-forbidden')).toBeTruthy();
      expect(screen.getByText("You don't have access")).toBeTruthy();
      expect(screen.queryByText('Try again')).toBeNull();
    });

    it('shows the forbidden state, and asks nothing, without activity_log.trail (a Super Admin)', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { trails: { 'trip/12': [trailEntry(1)] } });
      await open(server, {}, { caps: SUPER_ADMIN_CAPS });
      expect(await screen.findByTestId('trail-forbidden')).toBeTruthy();
      expect(screen.queryByTestId('trail-list')).toBeNull();
      expect(trailRequests(server)).toHaveLength(0);
    });

    it('checks the permission before the subject, as the server does: a refused person learns nothing', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server);
      await open(server, { type: 'task', id: 'x' }, { session: 'employee', caps: ['me.access'] });
      expect(await screen.findByTestId('trail-forbidden')).toBeTruthy();
      expect(screen.queryByTestId('trail-not-found')).toBeNull();
    });
  });

  describe('states', () => {
    it('shows a skeleton while the trail loads', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-trail/:type/:id', () => new Promise(() => undefined));
      await open(server);
      expect(await screen.findByTestId('trail-skeleton')).toBeTruthy();
    });

    it('says when nothing has been recorded yet', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { trails: {} });
      await open(server);
      expect(await screen.findByTestId('trail-empty')).toBeTruthy();
      expect(screen.getByText('No activity yet')).toBeTruthy();
    });

    it('shows the error with Try again, and loads once the server answers', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-trail/:type/:id', apiError('server_error', 'Something broke.', 500));
      await open(server);
      expect(await screen.findByText("Couldn't load the activity trail")).toBeTruthy();

      installActivityLogRoutes(server, { trails: { 'trip/12': [trailEntry(1)] } });
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Test Person 01 (TP9001) changed the trip')).toBeTruthy();
    });

    it('shows an error in plain words for an answer that is not the contract', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-trail/:type/:id', { entries: 'nope' });
      await open(server);
      expect(await screen.findByText("Couldn't load the activity trail")).toBeTruthy();
      expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    });

    it('shows the offline banner and keeps the entries it has', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { trails: { 'trip/12': [trailEntry(1)] } });
      const app = await open(server);
      await screen.findByText('Test Person 01 (TP9001) changed the trip');
      expect(screen.queryByTestId('offline-banner')).toBeNull();
      await app.setOnline(false);
      expect(await screen.findByTestId('offline-banner')).toBeTruthy();
      expect(screen.getByText('Test Person 01 (TP9001) changed the trip')).toBeTruthy();
    });

    it('says when the list was cut at the newest 300', async () => {
      const server = createFakeServer();
      const entries = Array.from({ length: 300 }, (_, i) => trailEntry(1 + (i % 59), { text: `Line ${i}` }));
      installActivityLogRoutes(server, { trails: { 'trip/12': entries } });
      await open(server);
      expect(await screen.findByText('Showing the latest 300 entries.')).toBeTruthy();
    });
  });

  describe('privacy', () => {
    it('blocks screenshots and keeps its answer off the disk', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { trails: { 'trip/12': [trailEntry(1)] } });
      const app = await open(server);
      await screen.findByText('Test Person 01 (TP9001) changed the trip');
      expect(usePreventScreenCapture).toHaveBeenCalled();
      const queries = app.client.getQueryCache().findAll({ queryKey: ['activity_log', 'trail'] });
      expect(queries).toHaveLength(1);
      expect(queries[0].meta).toMatchObject({ persist: false });
    });
  });
});
