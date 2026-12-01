import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { JobsScreen } from '../screens/JobsScreen';
import { MANAGE_CAPS, READ_ONLY_CAPS, applicant, installCareerRoutes, job } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

const manifests = [manifest];
const listRequests = (server: FakeServer) => server.requests('GET /hr/careers');

async function open(server: FakeServer, caps: string[] = MANAGE_CAPS) {
  return renderWithApp(<JobsScreen />, { session: 'hrHod', caps, server, manifests });
}

describe('the list', () => {
  it('shows each job with its title, "department · location", a status pill with icon and word, and its applicant count', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [
        job(1, { is_published: true }),
        job(2, { location: null }),
        job(3, { is_expired: true, is_published: true }),
      ],
      [applicant(1, 101), applicant(2, 101), applicant(3, 101)],
    );
    await open(server);

    expect(await screen.findByText('Test Job 01')).toBeTruthy();
    // (Jobs 1 and 3 are both in the kitchen.)
    expect(screen.getAllByText('Test Kitchen · Test Site')).toHaveLength(2);
    // A job with no location shows the department alone.
    expect(screen.getByText('Test Rooms')).toBeTruthy();

    expect(within(screen.getByTestId('job-row-101-status')).getByText('Published')).toBeTruthy();
    expect(within(screen.getByTestId('job-row-102-status')).getByText('Draft')).toBeTruthy();
    // An expired job says so, whether or not it was published.
    expect(within(screen.getByTestId('job-row-103-status')).getByText('Expired')).toBeTruthy();

    expect(within(screen.getByTestId('job-row-101-count')).getByText('3')).toBeTruthy();
    expect(screen.getByTestId('job-row-102-count')).toHaveTextContent('No applicants');
    expect(screen.getByRole('button', { name: 'Test Job 01, Test Kitchen · Test Site, Published, 3 applicants' })).toBeTruthy();
    expect(screen.getByTestId('career-total')).toHaveTextContent('3 jobs');
  });

  it('opens a job when its row is pressed', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    const app = await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: /^Test Job 01/ }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/career/101');
  });
});

describe('the filters', () => {
  it('has a segmented All, Published, Draft and Expired that asks the server for that status', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1, { is_published: true }), job(2), job(3, { is_expired: true })]);
    await open(server);
    await screen.findByText('Test Job 01');
    for (const name of ['All', 'Published', 'Draft', 'Expired']) expect(screen.getByRole('radio', { name })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All', checked: true })).toBeTruthy();
    expect(listRequests(server)[0].query).toEqual({});

    await fireEvent.press(screen.getByRole('radio', { name: 'Published' }));
    await waitFor(() => expect(screen.queryByText('Test Job 02')).toBeNull());
    expect(screen.getByText('Test Job 01')).toBeTruthy();
    expect(listRequests(server).at(-1)?.query).toEqual({ status: 'published' });

    await fireEvent.press(screen.getByRole('radio', { name: 'Draft' }));
    expect(await screen.findByText('Test Job 02')).toBeTruthy();
    expect(screen.queryByText('Test Job 01')).toBeNull();
    expect(listRequests(server).at(-1)?.query).toEqual({ status: 'draft' });

    await fireEvent.press(screen.getByRole('radio', { name: 'Expired' }));
    expect(await screen.findByText('Test Job 03')).toBeTruthy();
    expect(listRequests(server).at(-1)?.query).toEqual({ status: 'expired' });
  });

  it('filters by department from the chip and clears it again', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1), job(2)]);
    await open(server);
    await screen.findByText('Test Job 01');
    expect(screen.getByText('Test Job 02')).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Department' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Test Rooms' }));
    // Wait for the filtered answer itself: "Test Job 01" also disappears while the filtered list is still loading.
    await waitFor(() => {
      expect(screen.queryByText('Test Job 01')).toBeNull();
      expect(screen.getByText('Test Job 02')).toBeTruthy();
    });
    expect(listRequests(server).at(-1)?.query).toEqual({ department: 'Test Rooms' });
    expect(screen.getByRole('checkbox', { name: 'Test Rooms', checked: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Test Rooms' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'All departments' }));
    // The unfiltered list was read at the start and is still fresh, so it comes back from the cache.
    expect(await screen.findByText('Test Job 01')).toBeTruthy();
    expect(screen.getByText('Test Job 02')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Department', checked: false })).toBeTruthy();
  });

  it('combines the status and the department', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1, { is_published: true }), job(2, { is_published: true })]);
    await open(server);
    await screen.findByText('Test Job 01');
    await fireEvent.press(screen.getByRole('radio', { name: 'Published' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Department' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Test Kitchen' }));
    await waitFor(() => expect(listRequests(server).at(-1)?.query).toEqual({ status: 'published', department: 'Test Kitchen' }));
  });
});

describe('Load more', () => {
  it('reads the next page of 15 when pressed and hides itself on the last page', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, Array.from({ length: 17 }, (_, index) => job(index + 1)));
    await open(server);
    await screen.findByText('Test Job 01');
    expect(screen.getByTestId('career-total')).toHaveTextContent('17 jobs');
    expect(screen.queryByText('Test Job 16')).toBeNull();
    expect(listRequests(server)).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Test Job 16')).toBeTruthy();
    expect(screen.getByText('Test Job 17')).toBeTruthy();
    expect(screen.getByText('Test Job 01')).toBeTruthy();
    expect(listRequests(server).at(-1)?.query).toEqual({ page: '2' });
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows no Load more button when everything fits on one page', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1), job(2)]);
    await open(server);
    await screen.findByText('Test Job 01');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('says so and offers another try when the next page fails', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, Array.from({ length: 17 }, (_, index) => job(index + 1)));
    await open(server);
    await screen.findByText('Test Job 01');
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /hr/careers' });

    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByTestId('career-list-more-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Job 16')).toBeTruthy();
  });
});

describe('states', () => {
  it('shows a skeleton while the first page loads', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/hr/careers', async () => {
      await gate;
      return ok([]);
    });
    await open(server);
    expect(await screen.findByTestId('career-list-skeleton')).toBeTruthy();
    await act(async () => {
      release();
    });
  });

  it('says there are no jobs yet, and offers New job to a person who may create one', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    const app = await open(server);
    expect(await screen.findByText('No jobs yet')).toBeTruthy();
    expect(screen.getByText('Tap + to create the first job.')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('career-list-empty')).getByRole('button', { name: 'New job' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/career/new');
  });

  it('says what an empty filter means', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    await open(server);
    await screen.findByText('Test Job 01');
    await fireEvent.press(screen.getByRole('radio', { name: 'Published' }));
    expect(await screen.findByText('No published jobs')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Expired' }));
    expect(await screen.findByText('No expired jobs')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Draft' }));
    expect(await screen.findByText('Test Job 01')).toBeTruthy();
  });

  it('shows an error with Try again, and the list after the retry', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /hr/careers' });
    await open(server);
    expect(await screen.findByTestId('career-list-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load jobs")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Job 01')).toBeTruthy();
    expect(screen.queryByTestId('career-list-error')).toBeNull();
  });

  it('shows the no-access card when the server answers 403', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    server.get('/hr/careers', forbidden());
    await open(server);
    expect(await screen.findByTestId('career-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('career-list-error')).toBeNull();
  });

  it('shows the no-access card, and asks for nothing, without career.access', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    await open(server, []);
    expect(await screen.findByTestId('career-forbidden')).toBeTruthy();
    expect(listRequests(server)).toHaveLength(0);
  });

  it('says it is offline and keeps the list that was loaded', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    const app = await open(server);
    await screen.findByText('Test Job 01');
    await app.setOnline(false);
    expect(await screen.findByText(/^Offline/)).toBeTruthy();
    expect(screen.getByText('Test Job 01')).toBeTruthy();
  });
});

describe('who sees what', () => {
  it('gives the New job button to a person with career.manage', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    const app = await open(server);
    await screen.findByText('Test Job 01');
    await fireEvent.press(screen.getByRole('button', { name: 'New job' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/career/new');
  });

  it('shows the list but no New job button to a person with career.access only', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    await open(server, READ_ONLY_CAPS);
    expect(await screen.findByText('Test Job 01')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New job' })).toBeNull();
  });

  it('offers no New job button in the empty list to a person with career.access only', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await open(server, READ_ONLY_CAPS);
    expect(await screen.findByText('No jobs yet')).toBeTruthy();
    expect(screen.getByText('Jobs that HR creates appear here.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New job' })).toBeNull();
  });
});
