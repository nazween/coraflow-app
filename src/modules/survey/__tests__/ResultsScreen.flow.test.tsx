/**
 * The results screen through the harness: a fake portal that answers `GET /surveys/{id}/results` for any filter set, the real
 * screen and its sheets. It covers the bars and the numbers (a dash when nobody answered), the filter chips that become query
 * parameters, the question sheet with the 1 to 5 distribution, and the states of a screen.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import { ResultsScreen } from '../screens/ResultsScreen';
import { defaultResults, SURVEY_CAPS, surveyPortal } from '../testing/portal';

async function open(server: FakeServer, options: { id?: string; caps?: string[] } = {}) {
  return renderWithApp(<ResultsScreen id={options.id ?? '2'} />, {
    session: 'hrHod',
    caps: options.caps ?? SURVEY_CAPS,
    server,
  });
}

const H = { includeHiddenElements: true } as const;
const RESULTS = 'GET /surveys/:id/results';
const lastQuery = (server: FakeServer) => server.requests(RESULTS).at(-1)?.query;

beforeEach(() => resetNetMonitor());

describe('the sections', () => {
  it('shows every section as a bar with its average written as a number', async () => {
    const { server } = surveyPortal();
    const app = await open(server);

    expect(await screen.findByTestId('section-row-pride')).toBeTruthy();
    expect(screen.getByTestId('section-bar-pride-value').props.children).toBe('4.2');
    expect(screen.getByTestId('section-bar-pride-fill').props.style).toMatchObject({ width: '84%' });
    expect(screen.getByTestId('section-bar-pride').props.accessibilityLabel).toBe('Pride, average 4.2 of 5');

    const [sent] = server.requests(RESULTS);
    expect(sent.bearer).toBe(app.token);
    expect(sent.path).toBe('/surveys/2/results');
    // No filter is on, so none is sent.
    expect(sent.query).toEqual({});
  });

  it('writes a dash, never 0, and draws an empty bar for a section nobody answered', async () => {
    const { server } = surveyPortal();
    await open(server);

    await screen.findByTestId('section-row-wellbeing');
    expect(screen.getByTestId('section-bar-wellbeing-value').props.children).toBe('–');
    expect(screen.getByTestId('section-bar-wellbeing-fill').props.style).toMatchObject({ width: '0%' });
    expect(screen.getByTestId('section-bar-wellbeing').props.accessibilityLabel).toBe('Wellbeing, no answers yet');
  });

  it('shows the total as a count-up numeral', async () => {
    const { server } = surveyPortal();
    await open(server);

    expect(await screen.findByLabelText('4 answers in total')).toBeTruthy();
    expect(screen.getByText('answers in total')).toBeTruthy();
  });

  it('says there are no answers yet, and still shows the sections with dashes', async () => {
    const portal = surveyPortal();
    portal.results = () => ({
      total: 0,
      links: [{ id: 11, name: 'Test Front Office', count: 0 }],
      sections: [{ key: 'pride', title: 'Pride', overall: null, by_link: { '11': null } }],
      questions: [],
    });
    await open(portal.server);

    expect(await screen.findByText('No answers yet.')).toBeTruthy();
    expect(screen.getByTestId('section-bar-pride-value').props.children).toBe('–');
  });

  it('says so when the server sends no sections at all', async () => {
    const portal = surveyPortal();
    portal.results = () => ({ total: 0, links: [], sections: [], questions: [] });
    await open(portal.server);

    expect(await screen.findByTestId('results-empty')).toBeTruthy();
  });
});

describe('the filter chips', () => {
  const chip = (name: string | RegExp) => screen.getByRole('checkbox', { name });

  it('are one for each of the five filters', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('section-row-pride');

    for (const key of ['link', 'gender', 'level', 'tenure', 'language']) expect(screen.getByTestId(`filter-chip-${key}`)).toBeTruthy();
    expect(chip('Department')).toBeTruthy();
    expect(chip('Gender')).toBeTruthy();
    expect(chip('Level')).toBeTruthy();
    expect(chip('Tenure')).toBeTruthy();
    expect(chip('Language')).toBeTruthy();
    expect(screen.queryByTestId('filter-clear')).toBeNull();
  });

  it('send the choice as a query parameter, and show it on the chip', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('section-row-pride');

    await fireEvent.press(chip('Gender'));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Female' }));

    await waitFor(() => expect(lastQuery(server)).toEqual({ gender: 'female' }));
    expect(await screen.findByRole('checkbox', { name: 'Gender: Female' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Gender: Female' }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('combine: the department link id, the profile choices and the language', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('section-row-pride');

    await fireEvent.press(chip('Department'));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Test Front Office' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ link: '11' }));

    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Level' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Level B' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ link: '11', level: 'b' }));

    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Tenure' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Over 5 years' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ link: '11', level: 'b', tenure: 'gt5' }));

    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Language' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Dhivehi' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ link: '11', level: 'b', tenure: 'gt5', language: 'dv' }));
  });

  it('go away again with "All" and with "Clear filters"', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('section-row-pride');

    await fireEvent.press(chip('Gender'));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Male' }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Language' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'English' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ gender: 'male', language: 'en' }));

    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Gender: Male' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'All' }));
    await waitFor(() => expect(lastQuery(server)).toEqual({ language: 'en' }));

    await fireEvent.press(await screen.findByTestId('filter-clear'));
    // The unfiltered numbers are still fresh in the cache from the first load, so they come back without another request.
    expect(await screen.findByLabelText('4 answers in total')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('filter-clear')).toBeNull());
    expect(screen.getByRole('checkbox', { name: 'Language' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Gender' })).toBeTruthy();
  });

  it('say how many answers match, and never show the old numbers under the new chips while the new ones come', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await screen.findByTestId('section-row-pride');

    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    portal.server.get('/surveys/:id/results', async (req) => {
      await held;
      return ok(defaultResults(req.query as Record<string, string>));
    });
    await fireEvent.press(chip('Language'));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Bangla' }));

    // The chips already say "Language: Bangla", so the unfiltered numbers must not stay under them as if they matched.
    await waitFor(() => expect(portal.server.requests(RESULTS)).toHaveLength(2));
    expect(await screen.findByRole('checkbox', { name: 'Language: Bangla' })).toBeTruthy();
    expect(screen.getByTestId('results-loading')).toBeTruthy();
    expect(screen.getByText('Loading these filters…')).toBeTruthy();
    expect(screen.queryByTestId('results-summary')).toBeNull();
    expect(screen.queryByLabelText('4 answers match these filters')).toBeNull();
    expect(screen.queryByText('answers match these filters')).toBeNull();
    expect(screen.queryByTestId('section-row-pride')).toBeNull();

    release();
    expect(await screen.findByLabelText('2 answers match these filters')).toBeTruthy();
    expect(screen.getByText('answers match these filters')).toBeTruthy();
  });

  it('say that nobody matches, and keep the dashes', async () => {
    const portal = surveyPortal();
    portal.results = (filters) =>
      Object.keys(filters).length === 0
        ? defaultResults()
        : { total: 0, links: [], sections: [{ key: 'pride', title: 'Pride', overall: null, by_link: [] }], questions: [] };
    await open(portal.server);
    await screen.findByTestId('section-row-pride');

    await fireEvent.press(chip('Gender'));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Female' }));

    expect(await screen.findByText('No answers match these filters.')).toBeTruthy();
    expect(screen.getByTestId('section-bar-pride-value').props.children).toBe('–');
  });
});

describe('a filter offline', () => {
  it('does not show the previous numbers for a filter set that was never loaded, and offers to clear the filters', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('section-row-pride');

    await app.setOnline(false);
    await screen.findByText("Offline · results can't be refreshed");
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Gender' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Female' }));

    expect(await screen.findByTestId('results-filter-offline')).toBeTruthy();
    expect(screen.getByText('Connect to load these filters')).toBeTruthy();
    expect(screen.queryByTestId('results-summary')).toBeNull();
    expect(screen.queryByTestId('section-row-pride')).toBeNull();
    expect(screen.queryByText(/match these filters/)).toBeNull();
    expect(server.requests(RESULTS)).toHaveLength(1);

    // "Clear filters" brings back what was loaded earlier.
    await fireEvent.press(screen.getByTestId('filter-clear'));
    expect(await screen.findByLabelText('4 answers in total')).toBeTruthy();
    expect(screen.getByTestId('section-row-pride')).toBeTruthy();
  });

  it('loads the filter set once the phone is back online', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('section-row-pride');

    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Language' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Bangla' }));
    expect(await screen.findByTestId('results-filter-offline')).toBeTruthy();

    await app.setOnline(true);
    expect(await screen.findByLabelText('2 answers match these filters')).toBeTruthy();
    expect(lastQuery(server)).toEqual({ language: 'bn' });
  });
});

describe('the question sheet', () => {
  it('shows the questions of a section with a bar, the average, and the 1 to 5 distribution as bars with their counts', async () => {
    const { server } = surveyPortal();
    await open(server);

    await fireEvent.press(await screen.findByTestId('section-row-pride'));

    expect(await screen.findByText('I am proud to work here')).toBeTruthy();
    expect(screen.getByText('4 answers')).toBeTruthy();
    expect(screen.getByTestId('question-bar-pride_1-value').props.children).toBe('4.3');
    expect(screen.getByTestId('question-bar-pride_1-fill').props.style).toMatchObject({ width: '85%' });
    // Five bars, 5 down to 1; each as long as its share of the four people who answered, with its count written beside it.
    const counts = { 5: '2', 4: '1', 3: '1', 2: '0', 1: '0' };
    const widths = { 5: '50%', 4: '25%', 3: '25%', 2: '0%', 1: '0%' };
    for (const score of [5, 4, 3, 2, 1] as const) {
      expect(screen.getByTestId(`question-dist-pride_1-${score}-count`).props.children).toBe(Number(counts[score]));
      expect(screen.getByTestId(`question-dist-pride_1-${score}-fill`).props.style).toMatchObject({ width: widths[score] });
    }
    expect(screen.getByTestId('question-dist-pride_1-5').props.accessibilityLabel).toBe('I am proud to work here, score 5, 2 answers');
    expect(screen.getByTestId('question-dist-pride_1-2').props.accessibilityLabel).toBe('I am proud to work here, score 2, 0 answers');
  });

  it('shows the average of each department link, with a dash for a link nobody answered', async () => {
    const { server } = surveyPortal();
    await open(server);

    await fireEvent.press(await screen.findByTestId('section-row-pride'));

    expect(await screen.findByText('By department')).toBeTruthy();
    expect(screen.getByTestId('section-link-bar-11-value').props.children).toBe('4.2');
    expect(screen.getByTestId('section-link-bar-12-value').props.children).toBe('–');
    expect(screen.getByTestId('section-link-bar-11').props.accessibilityLabel).toBe('Pride, Test Front Office, average 4.2 of 5');
  });

  it('writes a dash and draws five empty bars for a question nobody answered', async () => {
    const { server } = surveyPortal();
    await open(server);

    await fireEvent.press(await screen.findByTestId('section-row-wellbeing'));

    expect(await screen.findByText('I get enough rest')).toBeTruthy();
    expect(screen.getByText('0 answers')).toBeTruthy();
    expect(screen.getByTestId('question-bar-wellbeing_1-value').props.children).toBe('–');
    expect(screen.getByTestId('question-bar-wellbeing_1-fill').props.style).toMatchObject({ width: '0%' });
    for (const score of [1, 2, 3, 4, 5]) {
      expect(screen.getByTestId(`question-dist-wellbeing_1-${score}-fill`).props.style).toMatchObject({ width: '0%' });
    }
  });

  it('closes, and opens another section', async () => {
    const { server } = surveyPortal();
    await open(server);

    await fireEvent.press(await screen.findByTestId('section-row-pride'));
    expect(await screen.findByText('I am proud to work here')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('I am proud to work here', H)).toBeNull());

    await fireEvent.press(await screen.findByTestId('section-row-wellbeing'));
    expect(await screen.findByText('I get enough rest')).toBeTruthy();
  });
});

describe('the states', () => {
  it('shows the forbidden state and asks for nothing without survey.manage', async () => {
    const { server } = surveyPortal();
    await open(server, { caps: ['survey.access'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('filter-chips')).toBeNull();
    expect(server.requests(RESULTS)).toHaveLength(0);
    expect(server.requests('GET /surveys/:id')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    const { server } = surveyPortal();
    server.get('/surveys/:id/results', forbidden());
    await open(server);

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
  });

  it('says the round is not there for a 404, and asks the server nothing for an id that is not a number', async () => {
    const { server } = surveyPortal();
    await open(server, { id: 'abc' });

    expect(await screen.findByTestId('results-missing')).toBeTruthy();
    expect(server.requests(RESULTS)).toHaveLength(0);
  });

  it('shows a skeleton while it loads', async () => {
    const { server } = surveyPortal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/surveys/:id/results', async () => {
      await held;
      return ok(defaultResults());
    });
    await open(server);

    expect(await screen.findByTestId('results-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    release();
    expect(await screen.findByTestId('section-row-pride')).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the results when it is pressed', async () => {
    const { server } = surveyPortal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: RESULTS });
    await open(server);

    expect(await screen.findByTestId('results-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the results")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('section-row-pride')).toBeTruthy();
    expect(screen.queryByTestId('results-error')).toBeNull();
  });

  it('keeps what was loaded readable offline and says it cannot be refreshed', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('section-row-pride');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · results can't be refreshed")).toBeTruthy();
    expect(screen.getByTestId('section-row-pride')).toBeTruthy();
    // A section still opens from what is loaded.
    await fireEvent.press(screen.getByTestId('section-row-pride'));
    expect(await screen.findByText('I am proud to work here')).toBeTruthy();
    expect(within(screen.getByTestId('section-sheet')).getByText('By department')).toBeTruthy();
  });
});
