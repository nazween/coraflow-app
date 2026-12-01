import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, forbidden, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { DateField } from '../components/DateField';
import manifest from '../module';
import { JobFormScreen } from '../screens/JobFormScreen';
import { careerKeys } from '../keys';
import { parseJobDetail } from '../schemas';
import { MANAGE_CAPS, READ_ONLY_CAPS, applicant, detailOf, installCareerRoutes, job } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

const manifests = [manifest];
const posts = (server: FakeServer) => server.requests('POST /hr/careers');
const patches = (server: FakeServer) => server.requests('PATCH /hr/careers/:id');

async function fill(label: string, text: string) {
  await fireEvent.changeText(screen.getByLabelText(label), text);
}

async function chooseDepartment(name: string) {
  await fireEvent.press(screen.getByRole('button', { name: /^Department/ }));
  await fireEvent.press(await screen.findByRole('radio', { name }));
}

/** The smallest form the rules accept (the start date is today already). */
async function fillRequired(overrides: { title?: string; start?: string; expiry?: string } = {}) {
  await fill('Title', overrides.title ?? 'Test New Job');
  await chooseDepartment('Test Rooms');
  if (overrides.start) await fill('Start date', overrides.start);
  await fill('Expiry date', overrides.expiry ?? '31122099');
  await fill('Description', 'Test description of the job.');
}

async function openNew(server: FakeServer, caps: string[] = MANAGE_CAPS) {
  const app = await renderWithApp(<JobFormScreen />, { session: 'hrHod', caps, server, manifests });
  await screen.findByLabelText('Title');
  return app;
}

async function openEdit(server: FakeServer, id: string) {
  const app = await renderWithApp(<JobFormScreen id={id} />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests });
  await screen.findByLabelText('Title');
  return app;
}

describe('DateField', () => {
  it('takes digits, shows DD-MM-YYYY and gives the form an ISO date', async () => {
    const seen: string[] = [];
    function Harness() {
      const [value, setValue] = React.useState('');
      return (
        <DateField
          label="Start date"
          value={value}
          onChange={(next) => {
            seen.push(next);
            setValue(next);
          }}
        />
      );
    }
    await renderWithApp(<Harness />, { session: 'hrHod', caps: MANAGE_CAPS });
    const input = screen.getByLabelText('Start date');
    expect(input.props.keyboardType).toBe('number-pad');
    expect(input.props.placeholder).toBe('DD-MM-YYYY');

    await fireEvent.changeText(input, '2311');
    expect(screen.getByLabelText('Start date').props.value).toBe('23-11');
    await fireEvent.changeText(screen.getByLabelText('Start date'), '23112026');
    expect(screen.getByLabelText('Start date').props.value).toBe('23-11-2026');
    expect(seen.at(-1)).toBe('2026-11-23');
    // An impossible date is passed on as typed, for the form's rules to name.
    await fireEvent.changeText(screen.getByLabelText('Start date'), '31022026');
    expect(seen.at(-1)).toBe('31-02-2026');
  });

  it('shows an ISO value from the server as DD-MM-YYYY and shows its error', async () => {
    await renderWithApp(<DateField label="Expiry date" value="2026-12-31" onChange={() => undefined} error="Enter a real date as DD-MM-YYYY." />, {
      session: 'hrHod',
      caps: MANAGE_CAPS,
    });
    expect(screen.getByLabelText('Expiry date').props.value).toBe('31-12-2026');
    expect(screen.getByText('Enter a real date as DD-MM-YYYY.')).toBeTruthy();
  });
});

describe('the new job form', () => {
  it('has the groups of the plan: Basics, Pay, Dates, the three texts and the contact e-mail', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await openNew(server);
    for (const title of ['Basics', 'Pay', 'Dates', 'Description', 'Contact']) expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    for (const label of [
      'Title',
      'Location',
      'Job type',
      'Experience',
      'Age',
      'Salary from',
      'Salary to',
      'Start date',
      'Expiry date',
      'Description',
      'Requirements',
      'Benefits',
      'Contact email',
    ]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: /^Department/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'One more vacancy' })).toBeTruthy();
    for (const name of ['Visible', 'Hidden', 'Negotiable']) expect(screen.getByRole('radio', { name })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Visible', checked: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create job' })).toBeTruthy();
  });

  it('checks the form before sending: nothing is sent, and each missing field says so', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await openNew(server);

    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByText('Enter the job title.')).toBeTruthy();
    expect(screen.getByText('Choose a department.')).toBeTruthy();
    expect(screen.getByText('Enter the expiry date as DD-MM-YYYY.')).toBeTruthy();
    expect(screen.getByText('Describe the job.')).toBeTruthy();
    expect(posts(server)).toHaveLength(0);
  });

  it('asks for a start date when it is cleared', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await openNew(server);
    await fillRequired();
    await fill('Start date', '');
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByText('Enter the start date as DD-MM-YYYY.')).toBeTruthy();
    expect(posts(server)).toHaveLength(0);
  });

  it('refuses an expiry date before the start date, and accepts the same day', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await openNew(server);
    await fillRequired({ start: '01122099', expiry: '30112099' });
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByText("The expiry date can't be before the start date.")).toBeTruthy();
    expect(posts(server)).toHaveLength(0);

    await fill('Expiry date', '01122099');
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
  });

  it('names an impossible date', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await openNew(server);
    await fillRequired({ expiry: '31022099' });
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByText('Enter a real date as DD-MM-YYYY.')).toBeTruthy();
    expect(posts(server)).toHaveLength(0);
  });

  it('checks the e-mail format, and takes an empty one', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await openNew(server);
    await fillRequired();
    await fill('Contact email', 'careers@');
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByText('Enter a valid email address, like name@example.com.')).toBeTruthy();
    expect(posts(server)).toHaveLength(0);

    await fill('Contact email', '');
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(posts(server)[0].body).not.toHaveProperty('contact_email');
  });

  it('sends the job under the v1 names, creates a draft, and opens it', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, []);
    const app = await openNew(server);
    await fillRequired({ title: '  Test New Job ' });
    await fill('Location', 'Test Site');
    await fireEvent.press(screen.getByRole('button', { name: 'One more vacancy' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Negotiable' }));
    expect(screen.getByTestId('job-pay-hint')).toHaveTextContent(/Negotiable/);

    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    const [sent] = posts(server);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.body).toMatchObject({
      title: 'Test New Job',
      department: 'Test Rooms',
      location: 'Test Site',
      vacancies: 2,
      salary_visibility: 'negotiable',
      expired_date: '2099-12-31',
      description: 'Test description of the job.',
    });
    expect(sent.body).not.toHaveProperty('job_title');
    expect(state.jobs[0].is_published).toBe(false);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith(`/m/career/${state.jobs[0].id}`));
    expect(toastStore.get().current?.message).toBe('Job created as a draft');
  });

  it("puts the server's 422 under the field it names", async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await openNew(server);
    await fillRequired({ title: 'Taken Title' });
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByText('That title is already used.')).toBeTruthy();
    expect(screen.queryByTestId('job-form-banner')).toBeNull();
  });

  it('shows a 422 for a field the form does not have as a message above the button', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    server.post('/hr/careers', validationFailed({ slug: ['The slug has already been taken.'] }, 'Please check the form.'), { idempotency: 'required' });
    await openNew(server);
    await fillRequired();
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await within(await screen.findByTestId('job-form-banner')).findByText('Please check the form.')).toBeTruthy();
  });

  it('shows the server\'s sentence for any other refusal', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    server.failNext(apiError('forbidden', "You don't have access to this.", 403), { match: 'POST /hr/careers' });
    await openNew(server);
    await fillRequired();
    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
  });

  it('keeps the same key when the answer was lost, so a second press never makes a second job', async () => {
    const server = createFakeServer();
    const state = installCareerRoutes(server, []);
    await openNew(server);
    await fillRequired();
    server.dropResponse({ match: 'POST /hr/careers' });

    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    expect(await screen.findByTestId('job-form-banner')).toBeTruthy();
    expect(state.jobs).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Create job' }));
    await waitFor(() => expect(posts(server)).toHaveLength(2));
    const [first, second] = posts(server);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second.replayed).toBe(true);
    expect(state.jobs).toHaveLength(1);
  });

  it('is disabled while offline, and says why', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    const app = await openNew(server);
    await app.setOnline(false);
    expect(await screen.findByTestId('job-form-offline')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create job' })).toBeDisabled();
  });
});

describe('who may open the form', () => {
  it('shows the no-access card to a person who may not manage jobs, and asks for nothing', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await renderWithApp(<JobFormScreen />, { session: 'hrHod', caps: READ_ONLY_CAPS, server, manifests });
    expect(await screen.findByTestId('career-form-forbidden')).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(server.requests('GET /hr/careers/options')).toHaveLength(0);
  });

  it('shows the no-access card when the server refuses the pick lists', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    server.get('/hr/careers/options', forbidden());
    await renderWithApp(<JobFormScreen />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests });
    expect(await screen.findByTestId('career-form-forbidden')).toBeTruthy();
  });

  it('shows an error with Try again when the pick lists cannot be read', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /hr/careers/options' });
    await renderWithApp(<JobFormScreen />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests });
    expect(await screen.findByTestId('career-form-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Title')).toBeTruthy();
  });
});

describe('the edit form', () => {
  it('starts from the saved job and sends the whole form with PATCH', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1, { benefits: 'Test meals' })], [applicant(1, 101)]);
    const app = await openEdit(server, '101');
    expect(screen.getByLabelText('Title').props.value).toBe('Test Job 01');
    expect(screen.getByLabelText('Start date').props.value).toBe('01-11-2026');
    expect(screen.getByLabelText('Expiry date').props.value).toBe('31-12-2026');
    expect(screen.getByLabelText('Benefits').props.value).toBe('Test meals');
    expect(screen.getByRole('button', { name: 'Department, Test Kitchen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();

    await fill('Title', 'Test Job Renamed');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    const [sent] = patches(server);
    expect(sent.path).toBe('/hr/careers/101');
    expect(sent.body).toMatchObject({
      title: 'Test Job Renamed',
      department: 'Test Kitchen',
      salary_visibility: 'visible',
      start_date: '2026-11-01',
      expired_date: '2026-12-31',
      description: 'Description of test job 01.',
      benefits: 'Test meals',
      contact_email: 'careers@example.test',
    });
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Changes saved'));
    expect(app.router!.back.mock.calls.length + app.router!.replace.mock.calls.length).toBeGreaterThan(0);
  });

  it.each([
    ['a day-old copy', 23 * 60 * 60_000],
    ['a copy that still counts as fresh', 0],
  ])('starts from the job as the server holds it now, not from %s in the cache', async (_label, age) => {
    const server = createFakeServer();
    // Another HR user changed the job on the website after this phone cached it.
    const routes = installCareerRoutes(server, [job(1, { benefits: 'Test meals and transport', location: 'Test Island' })]);
    const old = detailOf(routes, job(1, { benefits: 'Test meals', location: 'Test Site' }));
    const client = createTestQueryClient();
    client.setQueryData(careerKeys.detail('101'), { data: parseJobDetail(old), meta: {} }, { updatedAt: Date.now() - age });

    await renderWithApp(<JobFormScreen id="101" />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests, client });
    await screen.findByLabelText('Title');
    expect(server.requests('GET /hr/careers/:id').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Benefits').props.value).toBe('Test meals and transport');

    await fill('Title', 'Test Job Renamed');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(patches(server)[0].body).toMatchObject({
      title: 'Test Job Renamed',
      benefits: 'Test meals and transport',
      location: 'Test Island',
    });
  });

  it('shows an error with Try again when the job cannot be read, even with an old copy in the cache', async () => {
    const server = createFakeServer();
    const routes = installCareerRoutes(server, [job(1)]);
    const client = createTestQueryClient();
    client.setQueryData(careerKeys.detail('101'), { data: parseJobDetail(detailOf(routes, job(1))), meta: {} }, { updatedAt: 0 });
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /hr/careers/101' });

    await renderWithApp(<JobFormScreen id="101" />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests, client });
    expect(await screen.findByTestId('career-form-error')).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
  });

  it('clears an emptied optional field with null', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1, { benefits: 'Test meals' })]);
    await openEdit(server, '101');
    await fill('Benefits', '');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(patches(server)[0].body).toMatchObject({ benefits: null });
  });

  it('puts a 422 under the field it names and leaves the form open', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, [job(1)]);
    server.patch('/hr/careers/:id', validationFailed({ title: ['That title is already used.'] }), { idempotency: 'required' });
    await openEdit(server, '101');
    await fill('Title', 'Another title');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('That title is already used.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('says so when the job is gone', async () => {
    const server = createFakeServer();
    installCareerRoutes(server, []);
    await renderWithApp(<JobFormScreen id="999" />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests });
    expect(await screen.findByTestId('career-form-not-found')).toBeTruthy();
  });
});
