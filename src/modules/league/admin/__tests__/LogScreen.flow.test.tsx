/**
 * The change log and Revert through the harness (NL-12, NL-13): who, when, what, before and after; Revert only where the
 * server says the change is revertible; and every answer of a revert: done, already reverted, not revertible, and a reason
 * asked for once the knockout has begun.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { LogScreen } from '../screens/LogScreen';
import { auditEntry, installFakeLeague, type FakeLeagueOptions } from '../testing/fakeLeague';
import { disabledOf, renderEditor, toastText } from '../testing/helpers';

const AUDIT = 'GET /league/audit';
const REVERT = 'POST /league/audit/:id/revert';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

const ENTRIES = [
  auditEntry(12, {
    action: 'settings.tiebreaks',
    subject: 'Tie-breakers',
    before: { tiebreak_order: ['goal_difference', 'goals_for', 'wins', 'head_to_head'] },
    after: { tiebreak_order: ['goals_for', 'goal_difference', 'wins', 'head_to_head'] },
    revertible: false,
  }),
  auditEntry(11, { reason: 'Referee report', action: 'match.override', user_name: 'Test Editor', user_code: 'TP9001' }),
  auditEntry(10, { action: 'match.update', subject: 'Match 02 · Team C v Team D', reverted: true, revertible: false }),
  auditEntry(9, { action: 'team.update', subject: 'Team C', before: { name: 'Team C', country_code: null }, after: { name: 'India', country_code: 'in' } }),
];

async function setup(options: FakeLeagueOptions = {}) {
  const server = createFakeServer();
  const league = installFakeLeague(server, { audit: ENTRIES.map((entry) => ({ ...entry })), ...options });
  const app = await renderEditor(<LogScreen />, server);
  return { server, league, app };
}

describe('the list', () => {
  it('shows who, when, what and the change itself, newest first', async () => {
    const { server } = await setup();

    const first = await screen.findByTestId('league-audit-12');
    expect(within(first).getByText('Tie-breakers changed')).toBeTruthy();
    expect(within(first).getByText('Tie-breakers')).toBeTruthy();
    expect(within(first).getByText('Test Scorer · TP9002 · 22 Nov 2026 · 14:05')).toBeTruthy();
    expect(within(first).getByText('Order: Goal difference > Goals scored > Most wins > Head-to-head (two teams level) to Goals scored > Goal difference > Most wins > Head-to-head (two teams level)')).toBeTruthy();

    const override = screen.getByTestId('league-audit-11');
    expect(within(override).getByText('Result overridden')).toBeTruthy();
    expect(within(override).getByText('Test Editor · TP9001 · 22 Nov 2026 · 14:05')).toBeTruthy();
    expect(within(override).getByText('Status: Scheduled to Full time')).toBeTruthy();
    expect(within(override).getByText('Home goals: – to 2')).toBeTruthy();
    expect(within(override).getByText('Reason: Referee report')).toBeTruthy();

    const team = screen.getByTestId('league-audit-9');
    expect(within(team).getByText('Name: Team C to India')).toBeTruthy();
    expect(within(team).getByText('Country: – to India')).toBeTruthy();

    const order = screen.getAllByTestId(/^league-audit-\d+$/).map((row) => row.props.testID);
    expect(order).toEqual(['league-audit-12', 'league-audit-11', 'league-audit-10', 'league-audit-9']);
    expect(server.requests(AUDIT)).toHaveLength(1);
  });

  it('offers Revert only on an entry that is revertible and not undone', async () => {
    await setup();
    await screen.findByTestId('league-audit-12');

    expect(screen.queryByTestId('league-audit-12-revert')).toBeNull();
    expect(screen.getByTestId('league-audit-11-revert')).toBeTruthy();
    expect(screen.queryByTestId('league-audit-10-revert')).toBeNull();
    expect(screen.getByTestId('league-audit-9-revert')).toBeTruthy();
    // An undone change says so in words.
    expect(within(screen.getByTestId('league-audit-10')).getByText('Undone')).toBeTruthy();
    // And each button names what it undoes.
    expect(screen.getByRole('button', { name: 'Revert Team C' })).toBeTruthy();
  });

  it('says there are no changes yet', async () => {
    await setup({ audit: [] });
    expect(await screen.findByTestId('league-log-empty')).toBeTruthy();
  });

  it('says the log could not load, and loads it on "Try again"', async () => {
    const server = createFakeServer();
    installFakeLeague(server, { audit: ENTRIES.map((entry) => ({ ...entry })) });
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: AUDIT, times: 1 });
    await renderEditor(<LogScreen />, server);

    expect(await screen.findByTestId('league-log-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('league-audit-12')).toBeTruthy();
  });

  it('shows the first entries and "Show older changes" for the rest', async () => {
    const many = Array.from({ length: 45 }, (_, index) => auditEntry(500 - index, { revertible: false }));
    await setup({ audit: many });
    await screen.findByTestId('league-audit-500');
    expect(screen.getAllByTestId(/^league-audit-\d+$/)).toHaveLength(40);

    await fireEvent.press(screen.getByTestId('league-log-more'));
    expect(screen.getAllByTestId(/^league-audit-\d+$/)).toHaveLength(45);
    expect(screen.queryByTestId('league-log-more')).toBeNull();
  });

  it('reads the change log again on a pull, so a change made elsewhere appears without leaving the screen', async () => {
    const { server, league } = await setup();
    await screen.findByTestId('league-audit-12');
    expect(server.requests(AUDIT)).toHaveLength(1);
    // Someone else changes the league meanwhile (another phone, or the website).
    league.audit.unshift(auditEntry(13, { action: 'team.update', subject: 'Team D', revertible: false }));

    await act(async () => {
      await screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh();
    });

    await waitFor(() => expect(server.requests(AUDIT)).toHaveLength(2));
    expect(await screen.findByTestId('league-audit-13')).toBeTruthy();
    expect(server.requests('GET /league')).toHaveLength(2);
  });
});

describe('revert', () => {
  it('asks what goes back to what, and a yes sends the revert; the log is read again and the entry is undone', async () => {
    const { server, app } = await setup();
    await fireEvent.press(await screen.findByTestId('league-audit-11-revert'));

    expect(await screen.findByText('Undo this change?')).toBeTruthy();
    expect(screen.getByText('Match 01 · Team A v Team B goes back to how it was before Test Editor changed it on 22 Nov 2026 · 14:05.')).toBeTruthy();
    expect(server.requests(REVERT)).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(server.requests(REVERT)).toHaveLength(1));
    expect(server.requests(REVERT)[0].path).toBe('/league/audit/11/revert');
    expect(server.requests(REVERT)[0].body).toEqual({});
    expect(server.requests(REVERT)[0].idempotencyKey).toBeTruthy();
    await waitFor(() => expect(toastText()).toBe('Change undone.'));
    // The state is replaced from the answer; the log is the one thing read again.
    expect(server.requests('GET /league')).toHaveLength(1);
    expect(app.client.getQueryData(['league', 'state'])).toBeDefined();
    await waitFor(() => expect(server.requests(AUDIT)).toHaveLength(2));
    expect(await screen.findByText('Change undone')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('league-audit-11')).getByText('Undone')).toBeTruthy());
    expect(screen.queryByTestId('league-audit-11-revert')).toBeNull();
  });

  it('sends nothing on Cancel', async () => {
    const { server } = await setup();
    await fireEvent.press(await screen.findByTestId('league-audit-11-revert'));
    await screen.findByText('Undo this change?');
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await waitFor(() => expect(screen.queryByText('Undo this change?')).toBeNull());
    expect(server.requests(REVERT)).toHaveLength(0);
  });

  it('says it was already undone (409 already_reverted) and reads the log again', async () => {
    const { server, league } = await setup();
    await screen.findByTestId('league-audit-11-revert');
    // Another editor undid it a moment ago: the log on screen does not know yet.
    league.audit.find((entry) => entry.id === 11)!.reverted = true;
    league.audit.find((entry) => entry.id === 11)!.revertible = false;

    await fireEvent.press(screen.getByTestId('league-audit-11-revert'));
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));

    await waitFor(() => expect(toastText()).toBe('That change was already undone.'));
    await waitFor(() => expect(server.requests(AUDIT)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId('league-audit-11-revert')).toBeNull());
    expect(within(screen.getByTestId('league-audit-11')).getByText('Undone')).toBeTruthy();
  });

  it('says it cannot be undone from here (409 not_revertible) and reads the log again', async () => {
    const { server, league } = await setup();
    await screen.findByTestId('league-audit-9-revert');
    league.audit.find((entry) => entry.id === 9)!.revertible = false;

    await fireEvent.press(screen.getByTestId('league-audit-9-revert'));
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));

    await waitFor(() => expect(toastText()).toBe('That kind of change cannot be undone from here.'));
    await waitFor(() => expect(server.requests(AUDIT)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId('league-audit-9-revert')).toBeNull());
  });

  it('asks for a reason once the knockout has begun, then sends the revert again with it', async () => {
    const { server } = await setup({ knockoutStarted: true });
    await fireEvent.press(await screen.findByTestId('league-audit-11-revert'));
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));

    expect(await screen.findByText('Qualification is locked')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Override and undo' })).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('league-reason-field'), 'Entered on the wrong match');
    await waitFor(() => expect(disabledOf('league-reason-submit')).toBe(false));
    await fireEvent.press(screen.getByTestId('league-reason-submit'));

    await waitFor(() => expect(server.requests(REVERT)).toHaveLength(2));
    expect(server.requests(REVERT)[0].body).toEqual({});
    expect(server.requests(REVERT)[1].body).toEqual({ override_reason: 'Entered on the wrong match' });
    await waitFor(() => expect(toastText()).toBe('Change undone.'));
  });
});
