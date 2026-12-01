import { Share } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import manifest from '../module';
import { JobScreen } from '../screens/JobScreen';
import { MANAGE_CAPS, READ_ONLY_CAPS, applicant, installCareerRoutes, job } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

afterEach(() => {
  jest.restoreAllMocks();
});

const manifests = [manifest];
const publishes = (server: FakeServer) => server.requests('POST /hr/careers/:id/publish');
const unpublishes = (server: FakeServer) => server.requests('POST /hr/careers/:id/unpublish');
const deletes = (server: FakeServer) => server.requests('DELETE /hr/careers/:id');

async function openJob(server: FakeServer, caps: string[] = MANAGE_CAPS, id = '101') {
  const app = await renderWithApp(<JobScreen id={id} />, { session: 'hrHod', caps, server, manifests });
  return app;
}

describe('the job', () => {
  it('shows the facts, the posting and the counts per applicant status', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1, { benefits: 'Test meals', is_published: true, published_at: '2026-11-20T09:00:00+05:00' })],
      [
        applicant(1, 101, { status: 'pending' }),
        applicant(2, 101, { status: 'pending' }),
        applicant(3, 101, { status: 'shortlisted' }),
        applicant(4, 101, { status: 'hired' }),
      ],
    );
    await openJob(server);

    expect(await screen.findByTestId('career-job-title')).toHaveTextContent('Test Job 01');
    expect(screen.getByText('Test Kitchen · Test Site')).toBeTruthy();
    expect(within(screen.getByTestId('job-status')).getByText('Published')).toBeTruthy();
    expect(screen.getByTestId('career-job-vacancies')).toHaveTextContent(/Vacanciess*2/);
    expect(screen.getByTestId('career-job-pay')).toHaveTextContent(/1000 – 2000/);
    expect(screen.getByText('Shown to applicants')).toBeTruthy();
    expect(screen.getByText('1 Nov 2026')).toBeTruthy();
    expect(screen.getByText('31 Dec 2026')).toBeTruthy();
    expect(screen.getByText('careers@example.test')).toBeTruthy();
    expect(screen.getByTestId('career-job-description')).toHaveTextContent('Description of test job 01.');
    expect(screen.getByTestId('career-job-requirements')).toHaveTextContent('Requirements of test job 01.');
    expect(screen.getByTestId('career-job-benefits')).toHaveTextContent('Test meals');

    const counts = screen.getByTestId('career-job-counts');
    expect(within(counts).getByText('Pending 2')).toBeTruthy();
    expect(within(counts).getByText('Reviewed 0')).toBeTruthy();
    expect(within(counts).getByText('Shortlisted 1')).toBeTruthy();
    expect(within(counts).getByText('Rejected 0')).toBeTruthy();
    expect(within(counts).getByText('Hired 1')).toBeTruthy();
  });

  it('shows a draft with "Not published" and leaves out a posting text the job does not have', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1, { requirements: null, benefits: null })]);
    await openJob(server);
    await screen.findByTestId('career-job-title');
    expect(within(screen.getByTestId('job-status')).getByText('Draft')).toBeTruthy();
    expect(screen.getByTestId('career-job-published')).toHaveTextContent(/Not published/);
    expect(screen.queryByTestId('career-job-requirements')).toBeNull();
    expect(screen.queryByTestId('career-job-benefits')).toBeNull();
  });

  it('opens the applicants from the row and from the bar', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await openJob(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Applicants, 1 applicant' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/career/101/applicants');
    await fireEvent.press(screen.getByRole('button', { name: 'Applicants' }));
    expect(app.router?.push).toHaveBeenCalledTimes(2);
  });
});

describe('the public link', () => {
  it('shows the link with Copy and Share, and hands it to the share sheet', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await openJob(server);

    expect(await screen.findByTestId('job-public-link-url')).toHaveTextContent('https://portal.test/careers/test-job-01');
    await fireEvent.press(screen.getByRole('button', { name: 'Copy link' }));
    expect(share).toHaveBeenLastCalledWith({ message: 'https://portal.test/careers/test-job-01' });

    await fireEvent.press(screen.getByRole('button', { name: 'Share link' }));
    const sent = share.mock.calls.at(-1)?.[0] as { message: string; url?: string };
    expect(`${sent.message} ${sent.url ?? ''}`).toContain('https://portal.test/careers/test-job-01');
    expect(sent.message).toContain('Test Job 01');
  });

  it('says so when the share sheet will not open', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    jest.spyOn(Share, 'share').mockRejectedValue(new Error('no sheet'));
    await openJob(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("Couldn't open the share sheet. Try again."));
  });

  it('shows no link for an old job without a public page', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1, { slug: null })]);
    await openJob(server);
    await screen.findByTestId('career-job-title');
    expect(screen.queryByTestId('job-public-link')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
  });
});

describe('publish', () => {
  it('asks first, and the question says the job goes into the staff feed for everyone', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    await openJob(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));

    expect(await screen.findByText('Publish this job?')).toBeTruthy();
    expect(screen.getByText('It goes into the staff feed for everyone, and everyone gets a notification.')).toBeTruthy();
    expect(publishes(server)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Publish this job?')).toBeNull());
    expect(publishes(server)).toHaveLength(0);
    expect(within(screen.getByTestId('job-status')).getByText('Draft')).toBeTruthy();
  });

  it('publishes after the confirmation, shows the job as published, and offers Unpublish', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1)]);
    await openJob(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(publishes(server)).toHaveLength(1));
    expect(publishes(server)[0].idempotencyKey).toBeTruthy();
    expect(state.jobs[0].is_published).toBe(true);
    expect(await within(await screen.findByTestId('job-status')).findByText('Published')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull());
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Published to the staff feed'));
  });

  it('on a 409 already_published refreshes the job and shows the server\'s sentence', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1)]);
    await openJob(server);
    await screen.findByRole('button', { name: 'Publish' });
    // Someone else published it on the website after this screen loaded.
    state.jobs[0].is_published = true;

    await fireEvent.press(screen.getByRole('button', { name: 'Publish' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(publishes(server)).toHaveLength(1));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('This job is already published.'));
    // The screen caught up: it now says Published and offers Unpublish.
    expect(await within(await screen.findByTestId('job-status')).findByText('Published')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeTruthy();
  });

  it('unpublishes after a confirmation', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1, { is_published: true })]);
    await openJob(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Unpublish' }));
    expect(await screen.findByText('Unpublish this job?')).toBeTruthy();
    expect(screen.getByText('It comes off the staff feed and the careers page. You can publish it again later.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Unpublish' }));

    await waitFor(() => expect(unpublishes(server)).toHaveLength(1));
    expect(state.jobs[0].is_published).toBe(false);
    expect(await within(await screen.findByTestId('job-status')).findByText('Draft')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy();
  });

  it('on a 409 not_published refreshes the job and shows the server\'s sentence', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1, { is_published: true })]);
    await openJob(server);
    await screen.findByRole('button', { name: 'Unpublish' });
    state.jobs[0].is_published = false;

    await fireEvent.press(screen.getByRole('button', { name: 'Unpublish' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Unpublish' }));

    await waitFor(() => expect(toastStore.get().current?.message).toBe('This job is not published.'));
    expect(await within(await screen.findByTestId('job-status')).findByText('Draft')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy();
  });

  it('keeps the same key when the answer was lost, and the server publishes once', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1)]);
    await openJob(server);
    await screen.findByRole('button', { name: 'Publish' });
    server.dropResponse({ match: 'POST /hr/careers/:id/publish' });

    await fireEvent.press(screen.getByRole('button', { name: 'Publish' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(publishes(server)).toHaveLength(1));
    await waitFor(() => expect(toastStore.get().current?.tone).toBe('danger'));

    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(publishes(server)).toHaveLength(2));
    expect(publishes(server)[1].idempotencyKey).toBe(publishes(server)[0].idempotencyKey);
    expect(state.jobs[0].feed_post_id).toBe(1001);
    expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeTruthy();
  });

  it('is disabled while offline', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    const app = await openJob(server);
    await screen.findByRole('button', { name: 'Publish' });
    await app.setOnline(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled());
  });
});

describe('delete', () => {
  async function openMenu() {
    await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
  }

  it('warns that applications may be removed with the job, and deletes only after a yes', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await openJob(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete job' }));

    expect(await screen.findByText('Delete this job?')).toBeTruthy();
    expect(screen.getByText(/Its applications may be removed with it\./)).toBeTruthy();
    expect(deletes(server)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletes(server)).toHaveLength(1));
    expect(deletes(server)[0].idempotencyKey).toBeTruthy();
    expect(state.jobs).toHaveLength(0);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Job deleted'));
    expect(app.router!.back.mock.calls.length + app.router!.replace.mock.calls.length).toBeGreaterThan(0);
  });

  it('does nothing when the question is cancelled', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1)]);
    await openJob(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete job' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete this job?')).toBeNull());
    expect(deletes(server)).toHaveLength(0);
    expect(state.jobs).toHaveLength(1);
  });

  it('says so and stays when the delete fails', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: 'DELETE /hr/careers/:id' });
    const app = await openJob(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete job' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.tone).toBe('danger'));
    expect(toastStore.get().current?.message).toBe('Something went wrong on our side.');
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('career-job-title')).toBeTruthy();
  });

  it('opens the edit form from the same menu', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    const app = await openJob(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit job' }));
    await waitFor(() => expect(app.router?.push).toHaveBeenCalledWith('/m/career/101/edit'));
  });
});

describe('who sees what', () => {
  it('gives a person with career.manage the bar, the menu and the edit and delete choices', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    await openJob(server);
    expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Applicants' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();
  });

  it('shows the job but no bar and no menu to a person with career.access only', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await openJob(server, READ_ONLY_CAPS);
    expect(await screen.findByTestId('career-job-title')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unpublish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.queryByTestId('career-job-bar')).toBeNull();
    // The applicants stay reachable from their row.
    expect(screen.getByRole('button', { name: 'Applicants, 1 applicant' })).toBeTruthy();
  });
});

describe('states', () => {
  it('shows a skeleton while the job loads', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/hr/careers/:id', async () => {
      await gate;
      return forbidden();
    });
    await openJob(server);
    expect(await screen.findByTestId('career-job-skeleton')).toBeTruthy();
    release();
  });

  it('says so when the job is gone', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    const app = await openJob(server, MANAGE_CAPS, '999');
    expect(await screen.findByTestId('career-job-not-found')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to jobs' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/career');
  });

  it('shows an error with Try again, then the job', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /hr/careers/:id' });
    await openJob(server);
    expect(await screen.findByTestId('career-job-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('career-job-title')).toBeTruthy();
  });

  it('shows the no-access card when the server answers 403, and when the capability is missing', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    server.get('/hr/careers/:id', forbidden());
    await openJob(server);
    expect(await screen.findByTestId('career-job-forbidden')).toBeTruthy();
  });

  it('shows the no-access card and asks for nothing without career.access', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    await openJob(server, []);
    expect(await screen.findByTestId('career-job-forbidden')).toBeTruthy();
    expect(server.requests('GET /hr/careers/:id')).toHaveLength(0);
  });

  it('says it is offline and keeps the job that was loaded', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    const app = await openJob(server);
    await screen.findByTestId('career-job-title');
    await app.setOnline(false);
    expect(await screen.findByText(/^Offline/)).toBeTruthy();
    expect(screen.getByTestId('career-job-title')).toBeTruthy();
  });
});
