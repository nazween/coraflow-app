/**
 * The match editor through the harness: a fake league that keeps the rules of the real one (version check, confirmed result,
 * override after the knockout began), the real screen, the real sheets, confirms and toasts. One group per behaviour of the
 * plan (wave D section 5.5, NL-05): the list, a save, each conflict reason, the controls that depend on the status and the
 * stage, the kick-off, and the states around it.
 */
import { AccessibilityInfo } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, validationFailed } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { MatchesScreen } from '../screens/MatchesScreen';
import { installFakeLeague, type FakeLeagueOptions } from '../testing/fakeLeague';
import { disabledOf, renderEditor, stepBy, stepperValue, toastText } from '../testing/helpers';

// A test renderer has no native views, so findNodeHandle finds nothing: every view that is asked for gets a handle, and the
// views asked for are kept, so a test can say which one screen reader focus was sent to.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const PATCH = 'PATCH /league/matches/:id';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

async function setup(options: FakeLeagueOptions = {}, render: { offline?: boolean } = {}) {
  const server = createFakeServer();
  const league = installFakeLeague(server, options);
  const app = await renderEditor(<MatchesScreen />, server, render);
  return { server, league, app };
}

const openMatch = async (id: number) => fireEvent.press(await screen.findByTestId(`league-match-row-${id}`));
const choose = async (status: string) => fireEvent.press(await screen.findByRole('radio', { name: status }));
const save = async () => fireEvent.press(screen.getByTestId('league-match-save'));
const sent = (server: ReturnType<typeof createFakeServer>) => server.requests(PATCH);

describe('the list', () => {
  it('shows every match with its teams, its score and its status, the undated knockout last', async () => {
    await setup({ results: { 1: [2, 1] } });

    const row = await screen.findByTestId('league-match-row-101');
    expect(within(row).getByText('Team A v Team B')).toBeTruthy();
    expect(within(row).getByText('2 – 1')).toBeTruthy();
    expect(within(row).getByText('Full time')).toBeTruthy();
    expect(within(screen.getByTestId('league-match-row-102')).getByText('Scheduled')).toBeTruthy();
    expect(screen.getAllByTestId(/^league-match-row-1\d\d$/)).toHaveLength(17);
    // The semifinal and the final have no date yet: they sit under their own heading, after the days.
    const days = screen.getAllByTestId(/^league-admin-day-/);
    expect(days[days.length - 1].props.testID).toBe('league-admin-day-none');
    expect(within(days[days.length - 1]).getByText('Date to be announced')).toBeTruthy();
    expect(within(days[days.length - 1]).getByText('2nd place v 3rd place')).toBeTruthy();
  });

  it('asks for the league state once and for nothing else', async () => {
    const { server } = await setup();
    await screen.findByTestId('league-match-row-101');
    expect(server.requests('GET /league')).toHaveLength(1);
    expect(server.requests('GET /league/audit')).toHaveLength(0);
  });
});

describe('focus', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns to the row of the match when its sheet is closed', async () => {
    const asked: { props?: { testID?: string } }[] = [];
    jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => {
      if (node) asked.push(node as { props?: { testID?: string } });
      return node ? 7 : null;
    });
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await setup();
    await openMatch(101);
    await screen.findByTestId('league-match-save');
    focus.mockClear();
    asked.length = 0;

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(focus).toHaveBeenCalledWith(7));
    expect(asked.some((node) => node.props?.testID === 'league-match-row-101')).toBe(true);
  });
});

describe('saving a result', () => {
  it('sends the status, the scores, the kick-off and the version, puts the answer in the cache and shows a toast', async () => {
    const { server, league, app } = await setup();
    await openMatch(101);

    await choose('Full time');
    await stepBy('league-match-home-score', 'more', 'Team A goal', 2);
    await stepBy('league-match-away-score', 'more', 'Team B goal');
    expect(stepperValue('league-match-home-score')).toBe('2');
    await save();

    await waitFor(() => expect(sent(server)).toHaveLength(1));
    const [request] = sent(server);
    expect(request.path).toBe('/league/matches/101');
    expect(request.body).toEqual({
      status: 'completed',
      home_score: 2,
      away_score: 1,
      extra_time: false,
      home_penalties: null,
      away_penalties: null,
      kickoff_at: '2026-11-23T18:00',
      venue: 'Test Ground',
      version: 1,
    });
    expect(request.idempotencyKey).toBeTruthy();
    expect(request.bearer).toBe(app.token);

    await waitFor(() => expect(toastText()).toBe('Match 01 saved.'));
    // The answer's state replaces the cached league: the screen follows and nothing is asked a second time.
    const cached = app.client.getQueryData<{ data: { revision: number; matches: { version: number; status: string }[] } }>(['league', 'state']);
    expect(cached?.data.revision).toBe(league.state.revision);
    expect(cached?.data.matches[0]).toMatchObject({ version: 2, status: 'completed' });
    expect(server.requests('GET /league')).toHaveLength(1);
    expect(within(screen.getByTestId('league-match-row-101')).getByText('2 – 1')).toBeTruthy();
    // A write is sent now, with the server's answer in hand; it is never put in the outbox.
    expect(await app.outbox().list()).toEqual([]);
    await waitFor(() => expect(screen.queryByTestId('league-match-save')).toBeNull(), { timeout: 3000 });
  });

  it('keeps Save grey until something is changed', async () => {
    await setup();
    await openMatch(101);
    expect(disabledOf('league-match-save')).toBe(true);
    await choose('Live');
    expect(disabledOf('league-match-save')).toBe(false);
  });

  it('shows the scores only for a live or finished match, and leaves them out of the request otherwise', async () => {
    const { server } = await setup();
    await openMatch(101);

    expect(screen.queryByTestId('league-match-home-score')).toBeNull();
    await choose('Postponed');
    expect(screen.queryByTestId('league-match-home-score')).toBeNull();
    await save();

    await waitFor(() => expect(sent(server)).toHaveLength(1));
    expect(sent(server)[0].body).toMatchObject({ status: 'postponed', home_score: null, away_score: null });
  });

  it('keeps a score between 0 and 99', async () => {
    await setup({ results: { 1: [99, 0] } });
    await openMatch(101);
    const home = screen.getByTestId('league-match-home-score');
    const away = screen.getByTestId('league-match-away-score');

    expect(within(home).getByRole('button', { name: 'One more Team A goal' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(away).getByRole('button', { name: 'One less Team B goal' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(stepperValue('league-match-home-score')).toBe('99');
  });
});

describe('stale: someone else changed the match', () => {
  it('says so, reloads the sheet with the fresh values, and the next save carries the new version', async () => {
    const { server, league } = await setup();
    await openMatch(101);
    // Another editor saves the match while this sheet is open.
    league.saveElsewhere(1, { status: 'live', home_score: 1, away_score: 0, venue: 'Other Ground' });

    await choose('Full time');
    await stepBy('league-match-away-score', 'more', 'Team B goal');
    await save();

    expect(await screen.findByText('Someone else changed this match')).toBeTruthy();
    expect(screen.getByText('The latest values are on screen. Check them and save again.')).toBeTruthy();
    // The league was read again (a full state: the revision moved) and the form shows what is there now.
    await waitFor(() => expect(server.requests('GET /league')).toHaveLength(2));
    expect(league.sinces[1]).toBe('5');
    expect(screen.getByRole('radio', { name: 'Live', checked: true })).toBeTruthy();
    expect(stepperValue('league-match-home-score')).toBe('1');
    expect(stepperValue('league-match-away-score')).toBe('0');
    expect(screen.getByTestId('league-match-venue').props.value).toBe('Other Ground');
    expect(disabledOf('league-match-save')).toBe(true);

    // Check, change, save again: the request now carries version 2.
    await choose('Full time');
    await save();
    await waitFor(() => expect(sent(server)).toHaveLength(2));
    expect(sent(server)[0].body).toMatchObject({ version: 1 });
    expect(sent(server)[1].body).toMatchObject({ version: 2, status: 'completed', home_score: 1, away_score: 0, venue: 'Other Ground' });
    await waitFor(() => expect(toastText()).toBe('Match 01 saved.'));
    await waitFor(() => expect(screen.queryByText('Someone else changed this match')).toBeNull(), { timeout: 3000 });
  });
});

describe('confirm_overwrite: a confirmed result is replaced only after a yes', () => {
  it('asks, and a yes sends the same values again with confirm_overwrite', async () => {
    const { server } = await setup({ results: { 1: [2, 1] } });
    await openMatch(101);
    await stepBy('league-match-home-score', 'more', 'Team A goal');
    await save();

    expect(await screen.findByText('Replace the confirmed result?')).toBeTruthy();
    expect(screen.getByText(/already has a confirmed result \(2–1\)\. Replace it\?/)).toBeTruthy();
    expect(sent(server)).toHaveLength(1);
    expect(sent(server)[0].body).not.toHaveProperty('confirm_overwrite');

    await fireEvent.press(screen.getByRole('button', { name: 'Replace result' }));

    await waitFor(() => expect(sent(server)).toHaveLength(2));
    expect(sent(server)[1].body).toMatchObject({ home_score: 3, away_score: 1, version: 1, confirm_overwrite: true });
    expect(sent(server)[1].idempotencyKey).not.toBe(sent(server)[0].idempotencyKey);
    await waitFor(() => expect(toastText()).toBe('Match 01 saved.'));
  });

  it('sends nothing more on Cancel and keeps the sheet and what was typed', async () => {
    const { server } = await setup({ results: { 1: [2, 1] } });
    await openMatch(101);
    await stepBy('league-match-home-score', 'more', 'Team A goal');
    await save();
    await screen.findByText('Replace the confirmed result?');

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Replace the confirmed result?')).toBeNull());
    expect(sent(server)).toHaveLength(1);
    expect(screen.getByTestId('league-match-save')).toBeTruthy();
    expect(stepperValue('league-match-home-score')).toBe('3');
  });
});

describe('override_required: the knockout has begun', () => {
  it('opens a reason sheet; the reason needs 5 characters; the same values are sent again with override_reason', async () => {
    const { server } = await setup({ knockoutStarted: true });
    await openMatch(101);
    await choose('Full time');
    await stepBy('league-match-home-score', 'more', 'Team A goal');
    await save();

    expect(await screen.findByText('Qualification is locked')).toBeTruthy();
    expect(screen.getByText(/The knockout games have begun/)).toBeTruthy();
    expect(sent(server)).toHaveLength(1);
    expect(disabledOf('league-reason-submit')).toBe(true);

    await fireEvent.changeText(screen.getByTestId('league-reason-field'), 'Ref');
    expect(disabledOf('league-reason-submit')).toBe(true);
    await fireEvent.changeText(screen.getByTestId('league-reason-field'), 'Referee report');
    await waitFor(() => expect(disabledOf('league-reason-submit')).toBe(false));
    await fireEvent.press(screen.getByTestId('league-reason-submit'));

    await waitFor(() => expect(sent(server)).toHaveLength(2));
    expect(sent(server)[1].body).toMatchObject({ status: 'completed', home_score: 1, away_score: 0, version: 1, override_reason: 'Referee report' });
    await waitFor(() => expect(toastText()).toBe('Match 01 saved.'));
  });

  it('cannot be closed while the save is out, so the reason sheet still opens when the answer asks for one', async () => {
    const { server } = await setup({ knockoutStarted: true });
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.patch('/league/matches/:id', async () => {
      await held;
      return apiError('conflict', 'The knockout games have begun. Give a reason to override.', 409, { reason: 'override_required', data: {} });
    });
    await openMatch(101);
    await choose('Full time');
    await stepBy('league-match-home-score', 'more', 'Team A goal');
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    await save();

    // While the answer is out the sheet has no close button, and the system back and the scrim do nothing either.
    await waitFor(() => expect(sent(server)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Close' })).toBeNull());
    expect(screen.getByTestId('league-match-save')).toBeTruthy();

    answer();
    expect(await screen.findByText('Qualification is locked')).toBeTruthy();
    expect(screen.getByTestId('league-reason-field')).toBeTruthy();
  });

  it('goes back to the form with everything still typed when the reason sheet is cancelled', async () => {
    const { server } = await setup({ knockoutStarted: true });
    await openMatch(101);
    await choose('Full time');
    await stepBy('league-match-home-score', 'more', 'Team A goal', 2);
    await save();
    await screen.findByText('Qualification is locked');

    // The reason sheet closes by its own close button (the form sheet is not open at the same time).
    await fireEvent.press(screen.getByRole('button', { name: /close/i }));

    expect(await screen.findByTestId('league-match-save')).toBeTruthy();
    expect(stepperValue('league-match-home-score')).toBe('2');
    expect(screen.getByRole('radio', { name: 'Full time', checked: true })).toBeTruthy();
    expect(sent(server)).toHaveLength(1);
  });
});

describe('the controls that follow the stage', () => {
  it('has no extra time for a league match', async () => {
    await setup();
    await openMatch(101);
    await choose('Full time');
    expect(screen.queryByRole('switch', { name: 'Extra time' })).toBeNull();
    expect(screen.queryByTestId('league-match-home-penalties')).toBeNull();
  });

  it('shows extra time for a knockout match with a score, and the penalties only once extra time is on', async () => {
    const { server } = await setup({ knockout: { semifinal: { teams: [2, 3] } } });
    await openMatch(116);

    // Not played yet: no score, no extra time.
    expect(screen.queryByRole('switch', { name: 'Extra time' })).toBeNull();
    await choose('Full time');
    expect(screen.getByRole('switch', { name: 'Extra time' })).toBeTruthy();
    expect(screen.queryByTestId('league-match-home-penalties')).toBeNull();

    await fireEvent.press(screen.getByRole('switch', { name: 'Extra time' }));
    expect(screen.getByTestId('league-match-home-penalties')).toBeTruthy();
    expect(screen.getByTestId('league-match-away-penalties')).toBeTruthy();

    // Level after extra time, so the shoot-out decides: 4 to 3.
    await stepBy('league-match-home-penalties', 'more', 'Team B penalty', 4);
    await stepBy('league-match-away-penalties', 'more', 'Team C penalty', 3);
    await save();

    await waitFor(() => expect(sent(server)).toHaveLength(1));
    expect(sent(server)[0].path).toBe('/league/matches/116');
    expect(sent(server)[0].body).toMatchObject({
      status: 'completed',
      home_score: 0,
      away_score: 0,
      extra_time: true,
      home_penalties: 4,
      away_penalties: 3,
    });
    await waitFor(() => expect(toastText()).toBe('Semifinal saved.'));
  });

  it('does not offer cancelled for a knockout match, and offers it for a league match', async () => {
    await setup({ knockout: { semifinal: { teams: [2, 3] } } });
    await openMatch(101);
    expect(screen.getByRole('radio', { name: 'Cancelled' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByTestId('league-match-save')).toBeNull(), { timeout: 3000 });

    await openMatch(116);
    await screen.findByTestId('league-match-save');
    expect(screen.queryByRole('radio', { name: 'Cancelled' })).toBeNull();
  });

  it('refuses a level finished knockout match with no shoot-out, before anything is sent', async () => {
    const { server } = await setup({ knockout: { semifinal: { teams: [2, 3] } } });
    await openMatch(116);
    await choose('Full time');
    await save();

    expect(await screen.findByText(/Switch on extra time to enter the shoot-out/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('switch', { name: 'Extra time' }));
    await save();
    expect(await screen.findByText('The penalty shoot-out cannot end level.')).toBeTruthy();
    expect(sent(server)).toHaveLength(0);
  });

  it('warns that a knockout match whose teams are not known yet cannot have a result', async () => {
    await setup();
    await openMatch(116);
    expect(await screen.findByText('Both teams are not decided yet')).toBeTruthy();
  });
});

describe('the kick-off and the venue', () => {
  it('masks the date and the time as they are typed and sends them as the portal writes them', async () => {
    const { server } = await setup();
    await openMatch(101);

    await fireEvent.changeText(screen.getByTestId('league-match-kickoff-date'), '01122026');
    await fireEvent.changeText(screen.getByTestId('league-match-kickoff-time'), '1930');
    expect(screen.getByTestId('league-match-kickoff-date').props.value).toBe('01-12-2026');
    expect(screen.getByTestId('league-match-kickoff-time').props.value).toBe('19:30');
    await fireEvent.changeText(screen.getByTestId('league-match-venue'), 'Main Ground');
    await save();

    await waitFor(() => expect(sent(server)).toHaveLength(1));
    expect(sent(server)[0].body).toMatchObject({ kickoff_at: '2026-12-01T19:30', venue: 'Main Ground', status: 'upcoming' });
  });

  it('refuses a date that does not exist, and sends nothing', async () => {
    const { server } = await setup();
    await openMatch(101);
    await fireEvent.changeText(screen.getByTestId('league-match-kickoff-date'), '31022026');
    await save();

    expect(await screen.findByText('Enter a real date as DD-MM-YYYY.')).toBeTruthy();
    expect(sent(server)).toHaveLength(0);
  });

  it('clears the kick-off when both fields are emptied', async () => {
    const { server } = await setup();
    await openMatch(101);
    await fireEvent.changeText(screen.getByTestId('league-match-kickoff-date'), '');
    await fireEvent.changeText(screen.getByTestId('league-match-kickoff-time'), '');
    await save();

    await waitFor(() => expect(sent(server)).toHaveLength(1));
    expect(sent(server)[0].body).toMatchObject({ kickoff_at: null });
  });

  it('shows the server\'s message next to the kick-off when it is refused (a team plays once a day)', async () => {
    const { server } = await setup();
    server.failNext(validationFailed({ kickoff_at: ['A team can play only once a day.'] }), { match: PATCH });
    await openMatch(101);
    await fireEvent.changeText(screen.getByTestId('league-match-kickoff-date'), '24112026');
    await save();

    expect(await screen.findByText('A team can play only once a day.')).toBeTruthy();
    expect(screen.getByTestId('league-match-save')).toBeTruthy();
  });
});

describe('other refusals and the states around the sheet', () => {
  it('shows the server\'s sentence for a conflict with any other reason', async () => {
    const { server } = await setup();
    server.failNext(apiError('conflict', 'This game cannot change right now.', 409, { reason: 'something_new', data: {} }), { match: PATCH });
    await openMatch(101);
    await choose('Live');
    await save();

    await waitFor(() => expect(toastText()).toBe('This game cannot change right now.'));
    expect(screen.getByTestId('league-match-save')).toBeTruthy();
  });

  it('tells a lost connection in a sentence and keeps the sheet', async () => {
    const { server } = await setup();
    server.dropResponse({ match: PATCH });
    await openMatch(101);
    await choose('Live');
    await save();
    await waitFor(() => expect(toastText()).toBe("Couldn't save. Check your connection."));
    expect(screen.getByTestId('league-match-save')).toBeTruthy();
  });

  it('refuses a person the server says is not an editor (403), and reads the league again', async () => {
    const { server, league } = await setup();
    server.failNext(apiError('forbidden', 'Only the approved tournament administrators can change the National League.', 403), { match: PATCH });
    await openMatch(101);
    await choose('Live');
    // The person was taken off the editor list: the league says so from the next revision on.
    league.state.can_edit = false;
    league.bump();
    await save();

    await waitFor(() => expect(toastText()).toBe('Only the approved league editors can change the league.'));
    // The league is read again, and now says the person cannot edit: the screen turns into the "no access" state.
    expect(await screen.findByTestId('league-admin-forbidden')).toBeTruthy();
  });

  it('keeps the saved list readable offline, says changes need a connection, and dims the rows', async () => {
    const { server, app } = await setup();
    await screen.findByTestId('league-match-row-101');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · the league can't be changed")).toBeTruthy();
    expect(screen.getByTestId('league-match-row-101').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('league-match-row-101'));
    expect(screen.queryByTestId('league-match-save')).toBeNull();
    expect(sent(server)).toHaveLength(0);
    expect(await app.outbox().list()).toEqual([]);
  });

  it('greys Save and sends or queues nothing when the connection drops while the sheet is open', async () => {
    const { server, app } = await setup();
    await openMatch(101);
    await choose('Live');
    expect(disabledOf('league-match-save')).toBe(false);

    await app.setOnline(false);

    await waitFor(() => expect(disabledOf('league-match-save')).toBe(true));
    await fireEvent.press(screen.getByTestId('league-match-save'));
    expect(sent(server)).toHaveLength(0);
    expect(await app.outbox().list()).toEqual([]);
  });

  it('says the league could not load, not an endless skeleton, when it is offline with nothing saved', async () => {
    await setup({}, { offline: true });
    expect(await screen.findByTestId('league-admin-offline-empty')).toBeTruthy();
    expect(screen.queryByTestId('league-admin-skeleton')).toBeNull();
  });
});
