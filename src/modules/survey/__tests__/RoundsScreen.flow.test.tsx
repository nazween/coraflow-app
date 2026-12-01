/**
 * The rounds screen through the harness: a fake portal that keeps rounds in memory, the real screen, the real sheet, toasts.
 * It covers the list with its states, "+" and its note, starting a round, and that every control is gated by survey.manage.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import { RoundsScreen } from '../screens/RoundsScreen';
import { SEED, SURVEY_CAPS, surveyPortal } from '../testing/portal';

async function open(server: FakeServer, options: { caps?: string[]; offline?: boolean } = {}) {
  return renderWithApp(<RoundsScreen />, {
    session: 'hrHod',
    caps: options.caps ?? SURVEY_CAPS,
    server,
    offline: options.offline,
  });
}

beforeEach(() => resetNetMonitor());

describe('the list', () => {
  it('shows every round with its status, answers and links, from the server, with the person\'s own token', async () => {
    const { server } = surveyPortal();
    const app = await open(server);

    const newest = await screen.findByTestId('round-row-2');
    expect(within(newest).getByText('Test round 2027')).toBeTruthy();
    expect(within(newest).getByText(/4 answers · 2 links · Started 23 Nov 2026/)).toBeTruthy();
    expect(within(screen.getByTestId('round-status-2')).getByText('Open')).toBeTruthy();

    const older = screen.getByTestId('round-row-1');
    expect(within(older).getByText('Test round 2026')).toBeTruthy();
    expect(within(older).getByText(/9 answers · 1 link · Started 10 Nov 2025/)).toBeTruthy();
    expect(within(screen.getByTestId('round-status-1')).getByText('Closed')).toBeTruthy();

    expect(screen.getByText('Surveys')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New round' })).toBeTruthy();
    const [sent] = server.requests('GET /surveys');
    expect(sent.bearer).toBe(app.token);
  });

  it('opens a round when its row is pressed', async () => {
    const { server } = surveyPortal();
    const app = await open(server);

    await fireEvent.press(await screen.findByTestId('round-row-2'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/survey/2');
  });

  it('shows the forbidden state and asks for nothing without survey.manage, and has no "+"', async () => {
    const { server } = surveyPortal();
    await open(server, { caps: ['survey.access'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('round-add')).toBeNull();
    expect(screen.queryByTestId('round-row-2')).toBeNull();
    expect(server.requests('GET /surveys')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    const { server } = surveyPortal();
    server.get('/surveys', forbidden());
    await open(server);

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('round-add')).toBeNull();
    expect(screen.queryByTestId('rounds-error')).toBeNull();
  });

  it('shows a skeleton while it loads', async () => {
    const { server } = surveyPortal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/surveys', async () => {
      await held;
      return ok([]);
    });
    await open(server);

    expect(await screen.findByTestId('rounds-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    release();
    expect(await screen.findByTestId('rounds-empty')).toBeTruthy();
  });

  it('says there are no rounds and offers to start the first one', async () => {
    const { server } = surveyPortal([]);
    await open(server);

    expect(await screen.findByTestId('rounds-empty')).toBeTruthy();
    expect(screen.getByText('No survey rounds yet')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Start the first round' }));
    expect(await screen.findByTestId('round-form-field')).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the list when it is pressed', async () => {
    const { server } = surveyPortal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /surveys' });
    await open(server);

    expect(await screen.findByTestId('rounds-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the surveys")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('round-row-2')).toBeTruthy();
    expect(screen.queryByTestId('rounds-error')).toBeNull();
  });

  it('keeps the loaded list readable offline, says changes need a connection, and greys "+"', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('round-row-2');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · surveys can't be changed")).toBeTruthy();
    expect(screen.getByTestId('round-row-2')).toBeTruthy();
    expect(screen.getByTestId('round-add').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByTestId('round-add'));
    expect(screen.queryByTestId('round-form-field')).toBeNull();
    expect(server.requests('POST /surveys')).toHaveLength(0);
  });
});

describe('the new round sheet', () => {
  const typeTitle = async (text: string) => fireEvent.changeText(await screen.findByTestId('round-form-field'), text);

  it('says that the department links are copied from the last round', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('round-row-2');

    await fireEvent.press(screen.getByRole('button', { name: 'New round' }));

    expect(await screen.findByText('Department links are copied from the last round.')).toBeTruthy();
    expect(screen.getAllByTestId('round-form-field')).toHaveLength(1);
  });

  it('starts the round with the trimmed title, says so, and opens the new round', async () => {
    const portal = surveyPortal();
    const app = await open(portal.server);
    await screen.findByTestId('round-row-2');

    await fireEvent.press(screen.getByRole('button', { name: 'New round' }));
    await typeTitle('  Test round 2028  ');
    await fireEvent.press(screen.getByTestId('round-form-submit'));

    expect(await screen.findByText('Started Test round 2028')).toBeTruthy();
    const [sent] = portal.server.requests('POST /surveys');
    expect(sent.body).toEqual({ title: 'Test round 2028' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.server.applied('POST /surveys')).toHaveLength(1);
    // The links of the newest round came along, and the screen moved to the new round.
    expect(portal.rounds.at(-1)?.links.map((link) => link.name)).toEqual(SEED[0].links.map((link) => link.name));
    await waitFor(() => expect(app.router?.push).toHaveBeenCalledWith('/m/survey/100'));
    await waitFor(() => expect(screen.queryByTestId('round-form-field')).toBeNull());
    expect(await screen.findByText('Test round 2028')).toBeTruthy();
  });

  it('asks for a title before it sends anything', async () => {
    const { server } = surveyPortal();
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'New round' }));
    await typeTitle('   ');
    await fireEvent.press(await screen.findByTestId('round-form-submit'));

    expect(await screen.findByText('Enter a title.')).toBeTruthy();
    expect(server.requests('POST /surveys')).toHaveLength(0);
  });

  it('refuses a title over 160 characters before it sends anything', async () => {
    const { server } = surveyPortal();
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'New round' }));
    await typeTitle('x'.repeat(161));
    await fireEvent.press(await screen.findByTestId('round-form-submit'));

    expect(await screen.findByText('A title can have at most 160 characters.')).toBeTruthy();
    expect(server.requests('POST /surveys')).toHaveLength(0);
  });

  it("puts the server's 422 sentence under the field and keeps the sheet open", async () => {
    const { server } = surveyPortal();
    server.post('/surveys', () => apiError('validation_failed', 'Please check the form.', 422, { fields: { title: ['That title is not allowed.'] } }), {
      idempotency: 'required',
    });
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'New round' }));
    await typeTitle('Test round');
    await fireEvent.press(await screen.findByTestId('round-form-submit'));

    expect(await screen.findByText('That title is not allowed.')).toBeTruthy();
    expect(screen.getByTestId('round-form-field').props.value).toBe('Test round');
  });

  it('sends one request when the button is pressed twice in a row', async () => {
    const { server } = surveyPortal();
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'New round' }));
    await typeTitle('Test round 2028');

    const submit = await screen.findByTestId('round-form-submit');
    await fireEvent.press(submit);
    await fireEvent.press(submit);

    await waitFor(() => expect(server.applied('POST /surveys')).toHaveLength(1));
    expect(server.requests('POST /surveys')).toHaveLength(1);
  });
});
