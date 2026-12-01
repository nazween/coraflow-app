import { Linking } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';

import { getAccessToken } from '@/lib/api';
import { FileError, downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, ok, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import manifest from '../module';
import { ApplicantScreen, CV_FAILED_MESSAGE, CV_GONE_MESSAGE } from '../screens/ApplicantScreen';
import { resetStatusStateForTests } from '../status';
import { MANAGE_CAPS, READ_ONLY_CAPS, applicant, installCareerRoutes, job } from '../testing/fixtures';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));

const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;
const STATUS_PATCH = 'PATCH /hr/careers/:id/applicants/:applicationId';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetStatusStateForTests();
});

afterEach(() => {
  jest.restoreAllMocks();
});

const manifests = [manifest];
const statusPatches = (server: FakeServer) => server.requests(STATUS_PATCH);

async function open(server: FakeServer, caps: string[] = MANAGE_CAPS, applicationId = '301') {
  const app = await renderWithApp(<ApplicantScreen jobId="101" applicationId={applicationId} />, {
    session: 'hrHod',
    caps,
    server,
    manifests,
  });
  return app;
}

function pillOf(text: string) {
  return within(screen.getByTestId('career-applicant-status')).getByText(text);
}

describe('the application', () => {
  it('shows who applied, when, the contact details, what they wrote and their expectations', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101, { status: 'reviewed' })]);
    await open(server);

    expect(await screen.findByTestId('career-applicant-name')).toHaveTextContent('Test Applicant 01');
    expect(screen.getByTestId('career-applicant-applied')).toHaveTextContent('Applied 19 Nov 2026');
    expect(pillOf('Reviewed')).toBeTruthy();
    expect(screen.getByText('applicant01@example.test')).toBeTruthy();
    expect(screen.getByText('7000101')).toBeTruthy();
    expect(screen.getByText('1500')).toBeTruthy();
    expect(screen.getByText('15 Dec 2026')).toBeTruthy();
    expect(screen.getByTestId('career-applicant-message')).toHaveTextContent('Message 01');
    expect(screen.getByTestId('career-applicant-cover-letter')).toHaveTextContent('Cover letter 01');
  });

  it('leaves out the message and the cover letter when the applicant wrote none', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101, { message: null, cover_letter: '  ' })]);
    await open(server);
    await screen.findByTestId('career-applicant-name');
    expect(screen.queryByTestId('career-applicant-message')).toBeNull();
    expect(screen.queryByTestId('career-applicant-cover-letter')).toBeNull();
  });

  it('never shows or keeps an IP address or a stored file name', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101, { linkedin_url: 'https://linkedin.example.test/in/test' })]);
    const app = await open(server);
    await screen.findByTestId('career-applicant-name');

    for (const secret of [/203\.0\.113/, /ip_address/i, /stored-file-name/, /cv_upload/]) {
      expect(screen.queryByText(secret)).toBeNull();
      expect(screen.queryByLabelText(secret)).toBeNull();
    }
    // The server (in this test) did send both, and the cache holds neither.
    const cache = JSON.stringify(app.client.getQueryCache().getAll().map((query) => query.state.data));
    expect(cache).toContain('Test Applicant 01');
    expect(cache).not.toMatch(/203\.0\.113|ip_address|stored-file-name|cv_upload/);
  });
});

describe('the contact rows and links', () => {
  it('opens the mail and phone apps from the e-mail and phone rows', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const open_ = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    await open(server);

    await fireEvent.press(await screen.findByRole('button', { name: 'Email, applicant01@example.test' }));
    expect(open_).toHaveBeenLastCalledWith('mailto:applicant01@example.test');
    await fireEvent.press(screen.getByRole('button', { name: 'Phone, 7000101' }));
    expect(open_).toHaveBeenLastCalledWith('tel:7000101');
  });

  it('shows an address or number that is not safe to link as plain text, not as a button', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1)],
      [applicant(1, 101, { email: 'a@example.test?bcc=other@example.test', phone: 'call me' })],
    );
    const open_ = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    await open(server);
    expect(await screen.findByText('a@example.test?bcc=other@example.test')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Email/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Phone/ })).toBeNull();
    expect(open_).not.toHaveBeenCalled();
  });

  it('opens LinkedIn and the portfolio in the browser, adding https to an address typed without it', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1)],
      [applicant(1, 101, { linkedin_url: 'https://linkedin.example.test/in/test-applicant', portfolio_url: 'portfolio.example.test/test' })],
    );
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'LinkedIn, https://linkedin.example.test/in/test-applicant' }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://linkedin.example.test/in/test-applicant');
    await fireEvent.press(screen.getByRole('button', { name: 'Portfolio, portfolio.example.test/test' }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://portfolio.example.test/test');
  });

  it('never opens a link that is not a web address', async () => {
    const server = createFakeServer();
    installCareerRoutes(
      server,
      [job(1)],
      [applicant(1, 101, { linkedin_url: 'javascript:alert(1)', portfolio_url: 'file:///etc/passwd' })],
    );
    await open(server);
    expect(await screen.findByText('javascript:alert(1)')).toBeTruthy();
    expect(screen.getByText('file:///etc/passwd')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^LinkedIn/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Portfolio/ })).toBeNull();
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  });

  it('shows no Links group for an applicant with no links', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server);
    await screen.findByTestId('career-applicant-name');
    expect(screen.queryByText('Links')).toBeNull();
  });

  it('says so when the phone cannot open a link', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'));
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Phone, 7000101' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("Couldn't open that on this phone."));
  });
});

describe("changing the applicant's status", () => {
  async function chooseStatus(name: string) {
    await fireEvent.press(await screen.findByRole('button', { name: 'Change status' }));
    await fireEvent.press(await screen.findByRole('button', { name }));
  }

  it('lists the five statuses, and picking the current one does nothing', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Change status' }));
    for (const name of ['Pending', 'Reviewed', 'Shortlisted', 'Rejected', 'Hired']) {
      expect(await screen.findByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByText('Test Applicant 01 is pending now.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pending' }));
    expect(await app.outbox().list({ module: 'career' })).toHaveLength(0);
    expect(statusPatches(server)).toHaveLength(0);
  });

  it('shows the new status at once and sends it through the outbox with the entry id as the key', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await screen.findByTestId('career-applicant-name');
    await app.setOnline(false);

    await chooseStatus('Shortlisted');
    await waitFor(() => expect(pillOf('Shortlisted')).toBeTruthy());
    const [entry] = await app.outbox().list({ module: 'career' });
    expect(entry).toMatchObject({
      kind: 'career.applicant_status',
      method: 'PATCH',
      path: '/hr/careers/101/applicants/301',
      body: { status: 'shortlisted' },
    });
    // Nothing has reached the server yet: the screen is ahead of it.
    expect(statusPatches(server)).toHaveLength(0);
    expect(state.applicants[0].status).toBe('pending');

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(STATUS_PATCH)).toHaveLength(1));
    expect(statusPatches(server)[0].idempotencyKey).toBe(entry.id);
    expect(statusPatches(server)[0].body).toEqual({ status: 'shortlisted' });
    expect(state.applicants[0].status).toBe('shortlisted');
    expect(pillOf('Shortlisted')).toBeTruthy();
  });

  it('keeps the new status when the server accepts it, and refreshes the job counts', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await screen.findByTestId('career-applicant-name');
    await app.client.prefetchQuery({
      queryKey: ['career', 'detail', 101],
      queryFn: () => ({ data: { id: 101 }, meta: {} }),
    });

    await chooseStatus('Hired');
    await waitFor(() => expect(server.applied(STATUS_PATCH)).toHaveLength(1));
    await waitFor(() => expect(app.client.getQueryState(['career', 'detail', 101])?.isInvalidated).toBe(true));
    expect(pillOf('Hired')).toBeTruthy();
  });

  it('rolls the status back and shows the server\'s sentence in a toast when the change is refused', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await screen.findByTestId('career-applicant-name');
    await app.setOnline(false);
    await chooseStatus('Rejected');
    await waitFor(() => expect(pillOf('Rejected')).toBeTruthy());

    server.failNext(validationFailed({ status: ['x'] }, 'That status is not allowed.'), { match: STATUS_PATCH });
    await app.setOnline(true);

    await waitFor(() => expect(toastStore.get().current?.message).toBe('That status is not allowed.'));
    expect(toastStore.get().current?.tone).toBe('danger');
    await waitFor(() => expect(pillOf('Pending')).toBeTruthy());
    expect(state.applicants[0].status).toBe('pending');
    // The refused entry is not sent again.
    expect(statusPatches(server)).toHaveLength(1);
  });

  it('rolls back when the application is gone (404)', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await screen.findByTestId('career-applicant-name');
    await app.setOnline(false);
    await chooseStatus('Reviewed');
    await waitFor(() => expect(pillOf('Reviewed')).toBeTruthy());

    server.failNext(apiError('not_found', "We couldn't find that application.", 404), { match: STATUS_PATCH });
    await app.setOnline(true);
    await waitFor(() => expect(toastStore.get().current?.message).toBe("We couldn't find that application."));
    await waitFor(() => expect(pillOf('Pending')).toBeTruthy());
  });

  it('is not offered to a person who may only read', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server, READ_ONLY_CAPS);
    await screen.findByTestId('career-applicant-name');
    expect(screen.queryByRole('button', { name: 'Change status' })).toBeNull();
  });
});

describe('Download CV', () => {
  it('is shown only when the application has a CV', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101, { cv_available: true }), applicant(2, 101, { cv_available: false })]);
    await open(server, MANAGE_CAPS, '301');
    expect(await screen.findByRole('button', { name: 'Download CV' })).toBeTruthy();
  });

  it('is not shown when there is no CV', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101), applicant(2, 101, { cv_available: false })]);
    await open(server, MANAGE_CAPS, '302');
    await screen.findByTestId('career-applicant-name');
    expect(screen.getByTestId('career-applicant-name')).toHaveTextContent('Test Applicant 02');
    expect(screen.queryByRole('button', { name: 'Download CV' })).toBeNull();
  });

  it('is not shown to a person who may only read', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server, READ_ONLY_CAPS);
    await screen.findByTestId('career-applicant-name');
    expect(screen.queryByRole('button', { name: 'Download CV' })).toBeNull();
    // Both actions need career.manage, so a reader gets no empty Actions card either.
    expect(screen.queryByText('Actions')).toBeNull();
  });

  it('downloads the file with the person\'s own token, through the one helper the app has', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    download.mockResolvedValue({ shared: true, fileName: 'Test-Applicant-01-CV.pdf' });
    const app = await open(server);

    await fireEvent.press(await screen.findByRole('button', { name: 'Download CV' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const options = download.mock.calls[0][0];
    expect(options).toMatchObject({
      url: '/hr/careers/101/applicants/301/cv',
      fileName: 'Test Applicant 01 CV.pdf',
      mime: 'application/pdf',
    });
    // The token comes from getAccessToken of "@/lib/api" and from nowhere else.
    expect(options.getToken).toBe(getAccessToken);
    await expect(Promise.resolve(options.getToken())).resolves.toBe(app.token);
    expect(toastStore.get().current).toBeNull();
  });

  it.each([
    ['docx', 'Test Applicant 01 CV.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['doc', 'Test Applicant 01 CV.doc', 'application/msword'],
    ['pdf', 'Test Applicant 01 CV.pdf', 'application/pdf'],
  ] as const)('names and types a %s CV by the file type the server gives', async (cvType, fileName, mime) => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101, { cv_type: cvType })]);
    download.mockResolvedValue({ shared: true, fileName });
    await open(server);

    await fireEvent.press(await screen.findByRole('button', { name: 'Download CV' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({ fileName, mime });
  });

  it('takes the CV to be a PDF when the server does not give its type', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101, { cv_type: null })]);
    download.mockResolvedValue({ shared: true, fileName: 'Test-Applicant-01-CV.pdf' });
    await open(server);

    await fireEvent.press(await screen.findByRole('button', { name: 'Download CV' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({ fileName: 'Test Applicant 01 CV.pdf', mime: 'application/pdf' });
  });

  it('says "This CV is no longer on file" for a 404', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    download.mockRejectedValue(new FileError({ status: 404, code: 'not_found', message: "We couldn't find that CV." }));
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Download CV' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(CV_GONE_MESSAGE));
    expect(CV_GONE_MESSAGE).toBe('This CV is no longer on file');
    // The button works again.
    expect(screen.getByRole('button', { name: 'Download CV' })).toBeEnabled();
  });

  it('says so for any other failure, in the server\'s words when it has them', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    download.mockRejectedValueOnce(new FileError({ status: 429, code: 'rate_limited', message: 'Too many downloads. Wait a moment.' }));
    download.mockRejectedValueOnce(new FileError({ status: 0, code: 'network', message: 'No connection.' }));
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Download CV' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Too many downloads. Wait a moment.'));
    resetToasts();
    await fireEvent.press(screen.getByRole('button', { name: 'Download CV' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(CV_FAILED_MESSAGE));
  });

  it('says so when the phone has no share sheet', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    download.mockResolvedValue({ shared: false, fileName: 'x.pdf' });
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Download CV' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("This phone can't share files."));
  });

  it('starts one download at a time', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    let finish: () => void = () => undefined;
    download.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ shared: true, fileName: 'x.pdf' });
        }),
    );
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Download CV' }));
    // While it runs the button shows its spinner and takes no more presses.
    await fireEvent.press(screen.getByTestId('career-applicant-cv'));
    expect(download).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download CV' })).toBeEnabled());
  });

  it('is grey while offline', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await screen.findByRole('button', { name: 'Download CV' });
    await app.setOnline(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download CV' })).toBeDisabled());
  });
});

describe('finding the application', () => {
  it('reads the next page of applicants when the one asked for is not on the first', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], Array.from({ length: 60 }, (_, index) => applicant(index + 1, 101)));
    await open(server, MANAGE_CAPS, '355');
    expect(await screen.findByTestId('career-applicant-name')).toHaveTextContent('Test Applicant 55');
    expect(server.requests('GET /hr/careers/:id/applicants')).toHaveLength(2);
  });

  it('says so when the application is not on the job', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server, MANAGE_CAPS, '999');
    expect(await screen.findByTestId('career-applicant-not-found')).toBeTruthy();
  });

  it('shows a skeleton while the list loads', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/hr/careers/:id/applicants', async () => {
      await gate;
      return ok([]);
    });
    await open(server);
    expect(await screen.findByTestId('career-applicant-skeleton')).toBeTruthy();
    release();
  });

  it('shows an error with Try again', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /hr/careers/:id/applicants' });
    await open(server);
    expect(await screen.findByTestId('career-applicant-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('career-applicant-name')).toBeTruthy();
  });

  it('shows the no-access card for a 403, and without career.access asks for nothing', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    server.get('/hr/careers/:id/applicants', forbidden());
    await open(server);
    expect(await screen.findByTestId('career-applicant-forbidden')).toBeTruthy();
  });

  it('shows the no-access card without career.access, and asks for nothing', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    await open(server, []);
    expect(await screen.findByTestId('career-applicant-forbidden')).toBeTruthy();
    expect(server.requests('GET /hr/careers/:id/applicants')).toHaveLength(0);
  });

  it('says it is offline and keeps the application that was loaded', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)], [applicant(1, 101)]);
    const app = await open(server);
    await screen.findByTestId('career-applicant-name');
    await app.setOnline(false);
    expect(await screen.findByText(/^Offline/)).toBeTruthy();
    expect(screen.getByTestId('career-applicant-name')).toBeTruthy();
  });
});
