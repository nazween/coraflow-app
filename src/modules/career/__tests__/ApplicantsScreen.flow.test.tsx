import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { ApplicantsScreen } from '../screens/ApplicantsScreen';
import { MANAGE_CAPS, READ_ONLY_CAPS, applicant, installCareerRoutes, job } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

const manifests = [manifest];
const listRequests = (server: FakeServer) => server.requests('GET /hr/careers/:id/applicants');

async function open(server: FakeServer, caps: string[] = MANAGE_CAPS, jobId = '101') {
  return renderWithApp(<ApplicantsScreen jobId={jobId} />, { session: 'hrHod', caps, server, manifests });
}

describe('the list', () => {
  it('shows each applicant with the name, the date applied and a status pill with icon and word', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1)],
      [
        applicant(1, 101, { status: 'pending', applied_at: '2026-11-20T09:30:00+05:00' }),
        applicant(2, 101, { status: 'shortlisted', applied_at: '2026-11-18T09:30:00+05:00' }),
        applicant(3, 101, { status: 'rejected', applied_at: null }),
      ],
    );
    await open(server);

    expect(await screen.findByText('Test Applicant 01')).toBeTruthy();
    expect(screen.getByText('Applied 20 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Applied 18 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Date not recorded')).toBeTruthy();
    expect(within(screen.getByTestId('applicant-row-301-status')).getByText('Pending')).toBeTruthy();
    expect(within(screen.getByTestId('applicant-row-302-status')).getByText('Shortlisted')).toBeTruthy();
    expect(within(screen.getByTestId('applicant-row-303-status')).getByText('Rejected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Test Applicant 01, Applied 20 Nov 2026, Pending' })).toBeTruthy();
  });

  it('shows no e-mail address, phone number, IP address or file name in the list', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server);
    await screen.findByText('Test Applicant 01');
    for (const secret of [/applicant01@example.test/, /7000101/, /203.0.113/, /stored-file-name/, /ip_address/]) {
      expect(screen.queryByText(secret)).toBeNull();
      expect(screen.queryByLabelText(secret)).toBeNull();
    }
  });

  it('opens an application when its row is pressed', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: /^Test Applicant 01/ }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/career/101/applicants/301');
  });

  it('names the job in the bar and shows a chip per status with its count', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1)],
      [applicant(1, 101, { status: 'pending' }), applicant(2, 101, { status: 'pending' }), applicant(3, 101, { status: 'hired' })],
    );
    await open(server);
    await screen.findByText('Test Applicant 01');
    expect(await screen.findByText('Test Job 01')).toBeTruthy();
    expect(await screen.findByRole('radio', { name: 'All, 3' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Pending, 2' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Reviewed, 0' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Shortlisted, 0' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Rejected, 0' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Hired, 1' })).toBeTruthy();
  });
});

describe('the status chips', () => {
  it('ask the server for one status at a time', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1)],
      [applicant(1, 101, { status: 'pending' }), applicant(2, 101, { status: 'shortlisted' }), applicant(3, 101, { status: 'hired' })],
    );
    await open(server);
    await screen.findByText('Test Applicant 01');
    expect(screen.getByText('Test Applicant 02')).toBeTruthy();
    expect(listRequests(server)[0].query).toEqual({ limit: '50' });

    await fireEvent.press(await screen.findByRole('radio', { name: 'Shortlisted, 1' }));
    // A status change has no cached page, so the list is a skeleton and Applicant 01 is already gone.
    // Wait until the shortlisted row is back, not merely until the previous row disappears.
    await waitFor(() => {
      expect(screen.queryByText('Test Applicant 01')).toBeNull();
      expect(screen.getByText('Test Applicant 02')).toBeTruthy();
    });
    expect(listRequests(server).at(-1)?.query).toEqual({ status: 'shortlisted', limit: '50' });

    await fireEvent.press(screen.getByRole('radio', { name: 'All, 3' }));
    expect(await screen.findByText('Test Applicant 01')).toBeTruthy();
    expect(screen.getByText('Test Applicant 03')).toBeTruthy();
  });

  it('say what an empty status means', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server);
    await screen.findByText('Test Applicant 01');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Hired, 0' }));
    expect(await screen.findByText('No hired applicants')).toBeTruthy();
  });
});

describe('Load more', () => {
  it('reads the next page with the cursor the server gave', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], Array.from({ length: 60 }, (_, index) => applicant(index + 1, 101)));
    await open(server);
    await screen.findByText('Test Applicant 01');
    expect(screen.queryByText('Test Applicant 55')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Test Applicant 55')).toBeTruthy();
    expect(listRequests(server).at(-1)?.query).toEqual({ cursor: '50', limit: '50' });
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});

describe('states', () => {
  it('says there are no applicants yet', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], []);
    await open(server);
    expect(await screen.findByText('No applicants yet')).toBeTruthy();
    expect(screen.getByText('People who apply on the careers page appear here.')).toBeTruthy();
  });

  it('shows a skeleton while the first page loads', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], []);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/hr/careers/:id/applicants', async () => {
      await gate;
      return ok([]);
    });
    await open(server);
    expect(await screen.findByTestId('career-applicants-skeleton')).toBeTruthy();
    release();
  });

  it('shows an error with Try again, then the list', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /hr/careers/:id/applicants' });
    await open(server);
    expect(await screen.findByTestId('career-applicants-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Applicant 01')).toBeTruthy();
  });

  it('says so when the job is gone', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [], []);
    await open(server, MANAGE_CAPS, '999');
    expect(await screen.findByTestId('career-applicants-not-found')).toBeTruthy();
  });

  it('shows the no-access card when the server answers 403', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], []);
    server.get('/hr/careers/:id/applicants', forbidden());
    await open(server);
    expect(await screen.findByTestId('career-applicants-forbidden')).toBeTruthy();
  });

  it('shows the no-access card and asks for nothing without career.access', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server, []);
    expect(await screen.findByTestId('career-applicants-forbidden')).toBeTruthy();
    expect(listRequests(server)).toHaveLength(0);
  });

  it('says it is offline and keeps the list that was loaded', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await screen.findByText('Test Applicant 01');
    await app.setOnline(false);
    expect(await screen.findByText(/^Offline/)).toBeTruthy();
    expect(screen.getByText('Test Applicant 01')).toBeTruthy();
  });

  it('shows the list to a person with career.access only', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server, READ_ONLY_CAPS);
    expect(await screen.findByText('Test Applicant 01')).toBeTruthy();
  });
});
