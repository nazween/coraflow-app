/**
 * The suggestions screen through the harness: the free-text answers grouped by question, a Pill with the language on every
 * row, a row that holds Thaana letters laid out right to left, and the same filters as the results.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import { SuggestionsScreen } from '../screens/SuggestionsScreen';
import { DHIVEHI_TEXT, SURVEY_CAPS, defaultSuggestions, surveyPortal } from '../testing/portal';

async function open(server: FakeServer, options: { id?: string; caps?: string[] } = {}) {
  return renderWithApp(<SuggestionsScreen id={options.id ?? '2'} />, {
    session: 'hrHod',
    caps: options.caps ?? SURVEY_CAPS,
    server,
  });
}

const SUGGESTIONS = 'GET /surveys/:id/suggestions';
const lastQuery = (server: FakeServer) => server.requests(SUGGESTIONS).at(-1)?.query;

beforeEach(() => resetNetMonitor());

describe('the rows', () => {
  it('are grouped by question, each with its text, its department and a Pill for the language', async () => {
    const { server } = surveyPortal();
    const app = await open(server);

    const facilities = await screen.findByTestId('suggestion-group-facilities_suggestions');
    expect(within(facilities).getByText('What would improve the facilities?')).toBeTruthy();
    expect(within(facilities).getByText('More hot water in the block.')).toBeTruthy();
    expect(within(facilities).getAllByText('Test Front Office')).toHaveLength(2);
    expect(within(facilities).getByText('English')).toBeTruthy();
    expect(within(facilities).getByText('Dhivehi')).toBeTruthy();

    const training = screen.getByTestId('suggestion-group-training_suggestions');
    expect(within(training).getByText('A first aid course.')).toBeTruthy();
    expect(within(training).getByText('Test Spa')).toBeTruthy();

    const [sent] = server.requests(SUGGESTIONS);
    expect(sent.bearer).toBe(app.token);
    expect(sent.path).toBe('/surveys/2/suggestions');
    expect(sent.query).toEqual({});
  });

  it('lay out a text with Thaana letters right to left, and an English text left to right', async () => {
    const { server } = surveyPortal();
    await open(server);

    const dhivehi = await screen.findByTestId('suggestion-facilities_suggestions-1');
    expect(dhivehi.props.style).toMatchObject({ direction: 'rtl' });
    const dhivehiText = screen.getByTestId('suggestion-facilities_suggestions-1-text');
    expect(dhivehiText.props.children).toBe(DHIVEHI_TEXT);
    expect(dhivehiText.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'rtl', textAlign: 'right' })]));

    const english = screen.getByTestId('suggestion-facilities_suggestions-0');
    expect(english.props.style).toMatchObject({ direction: 'ltr' });
    const englishText = screen.getByTestId('suggestion-facilities_suggestions-0-text');
    expect(englishText.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'ltr', textAlign: 'left' })]));
  });

  it('lay out by the words, not by the language the person picked: Thaana under an "en" row is still right to left', async () => {
    const portal = surveyPortal();
    portal.suggestions = () => [
      { department: 'Test Spa', language: 'en', question_key: 'q1', question: 'Question one', text: DHIVEHI_TEXT },
      { department: 'Test Spa', language: 'dv', question_key: 'q1', question: 'Question one', text: 'Written in English' },
    ];
    await open(portal.server);

    expect((await screen.findByTestId('suggestion-q1-0')).props.style).toMatchObject({ direction: 'rtl' });
    expect(screen.getByTestId('suggestion-q1-1').props.style).toMatchObject({ direction: 'ltr' });
  });

  it('show the words as written, and leave out a row with no text', async () => {
    const portal = surveyPortal();
    portal.suggestions = () => [
      { department: 'Test Spa', language: 'en', question_key: 'q1', question: 'Question one', text: '  Spaces <b>kept</b> & symbols  ' },
      { department: 'Test Spa', language: 'en', question_key: 'q1', question: 'Question one', text: '   ' },
    ];
    await open(portal.server);

    expect(await screen.findByText('  Spaces <b>kept</b> & symbols  ')).toBeTruthy();
    expect(screen.queryByTestId('suggestion-q1-1')).toBeNull();
  });

  it('name the round in the header', async () => {
    const { server } = surveyPortal();
    await open(server);

    expect(await screen.findAllByText('Suggestions')).not.toHaveLength(0);
    await waitFor(() => expect(screen.getAllByText('Test round 2027').length).toBeGreaterThan(0));
  });
});

describe('the filters', () => {
  it('are the same five chips, and become query parameters', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('suggestion-group-facilities_suggestions');

    for (const key of ['link', 'gender', 'level', 'tenure', 'language']) expect(screen.getByTestId(`filter-chip-${key}`)).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Language' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Dhivehi' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ language: 'dv' }));

    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Department' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Test Spa' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ link: '12', language: 'dv' }));
  });

  it('say that nothing matches, and offer no rows', async () => {
    const portal = surveyPortal();
    portal.suggestions = (filters) => (Object.keys(filters).length === 0 ? defaultSuggestions() : []);
    await open(portal.server);
    await screen.findByTestId('suggestion-group-facilities_suggestions');

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Gender' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Female' }));

    expect(await screen.findByText('No suggestions match these filters')).toBeTruthy();
    expect(screen.queryByTestId('suggestion-group-facilities_suggestions')).toBeNull();
  });
});

describe('a new filter set', () => {
  it('shows a skeleton under "Loading these filters…" while it comes, never the previous rows', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await screen.findByTestId('suggestion-group-facilities_suggestions');

    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    portal.server.get('/surveys/:id/suggestions', async () => {
      await held;
      return ok({ rows: [] });
    });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Gender' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Female' }));

    await waitFor(() => expect(portal.server.requests(SUGGESTIONS)).toHaveLength(2));
    expect(screen.getByTestId('suggestions-loading')).toBeTruthy();
    expect(screen.getByText('Loading these filters…')).toBeTruthy();
    expect(screen.queryByTestId('suggestion-group-facilities_suggestions')).toBeNull();
    expect(screen.queryByText('More hot water in the block.')).toBeNull();

    release();
    expect(await screen.findByText('No suggestions match these filters')).toBeTruthy();
  });

  it('offline, says to connect rather than showing the previous rows or "No suggestions match"', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('suggestion-group-facilities_suggestions');

    await app.setOnline(false);
    await screen.findByText("Offline · suggestions can't be refreshed");
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Gender' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Female' }));

    expect(await screen.findByTestId('suggestions-filter-offline')).toBeTruthy();
    expect(screen.getByText('Connect to load these filters')).toBeTruthy();
    expect(screen.queryByText('No suggestions match these filters')).toBeNull();
    expect(screen.queryByText('More hot water in the block.')).toBeNull();
    expect(server.requests(SUGGESTIONS)).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('filter-clear'));
    expect(await screen.findByText('More hot water in the block.')).toBeTruthy();
  });
});

describe('the states', () => {
  it('says there are no suggestions yet', async () => {
    const portal = surveyPortal();
    portal.suggestions = () => [];
    await open(portal.server);

    expect(await screen.findByTestId('suggestions-empty')).toBeTruthy();
    expect(screen.getByText('No suggestions yet')).toBeTruthy();
  });

  it('shows the forbidden state and asks for nothing without survey.manage', async () => {
    const { server } = surveyPortal();
    await open(server, { caps: ['survey.access'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(server.requests(SUGGESTIONS)).toHaveLength(0);
    expect(screen.queryByTestId('filter-chips')).toBeNull();
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    const { server } = surveyPortal();
    server.get('/surveys/:id/suggestions', forbidden());
    await open(server);

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
  });

  it('asks the server nothing for an id that is not a number', async () => {
    const { server } = surveyPortal();
    await open(server, { id: 'abc' });

    expect(await screen.findByTestId('suggestions-missing')).toBeTruthy();
    expect(server.requests(SUGGESTIONS)).toHaveLength(0);
  });

  it('shows an error with "Try again" that loads the rows when it is pressed', async () => {
    const { server } = surveyPortal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: SUGGESTIONS });
    await open(server);

    expect(await screen.findByTestId('suggestions-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the suggestions")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('suggestion-group-facilities_suggestions')).toBeTruthy();
  });

  it('keeps what was loaded readable offline and says it cannot be refreshed', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('suggestion-group-facilities_suggestions');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · suggestions can't be refreshed")).toBeTruthy();
    expect(screen.getByText('More hot water in the block.')).toBeTruthy();
  });
});
