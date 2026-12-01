/**
 * The tie-break settings through the harness (NL-09 to NL-11): the order of the four tie-breakers with up and down buttons,
 * resolving a tie, and the reseed of the knockout with its destructive confirm and its required reason. The reason sheet of an
 * override and the sentence of 409 `not_ready` are covered here too.
 */
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { SettingsScreen } from '../screens/SettingsScreen';
import { installFakeLeague, type FakeLeagueOptions } from '../testing/fakeLeague';
import { disabledOf, renderEditor, toastText } from '../testing/helpers';

// A test renderer has no native views, so findNodeHandle finds nothing: every view asked for gets a handle, and the views
// asked for are kept, so a test can say which one screen reader focus was sent to.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const SETTINGS = 'PATCH /league/settings';
const TIES = 'POST /league/ties';
const RESEED = 'POST /league/reseed';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

async function setup(options: FakeLeagueOptions = {}) {
  const server = createFakeServer();
  const league = installFakeLeague(server, options);
  const app = await renderEditor(<SettingsScreen />, server);
  return { server, league, app };
}

/** The labels of the tie-breakers on screen, top to bottom. */
function tiebreakOrder(): string[] {
  const list = screen.getByTestId('league-tiebreaks');
  return within(list)
    .getAllByTestId(/^league-tiebreaks-item-/)
    .map((row) => row.props.testID.replace('league-tiebreaks-item-', ''));
}

const move = async (label: string, direction: 'up' | 'down') => fireEvent.press(await screen.findByRole('button', { name: `Move ${label} ${direction}` }));

describe('the tie-breakers', () => {
  it('lists the four in the saved order, with buttons that name their tie-breaker, and none that cannot move', async () => {
    await setup();
    await screen.findByTestId('league-tiebreaks');

    expect(tiebreakOrder()).toEqual(['goal_difference', 'goals_for', 'wins', 'head_to_head']);
    expect(within(screen.getByTestId('league-tiebreaks-item-goal_difference')).getByText('Goal difference')).toBeTruthy();
    expect(screen.getByText('Head-to-head (two teams level)')).toBeTruthy();
    // The first cannot go up and the last cannot go down.
    expect(screen.getByRole('button', { name: 'Move Goal difference up' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Move Goal difference down' }).props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.getByRole('button', { name: 'Move Head-to-head (two teams level) down' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(disabledOf('league-tiebreaks-save')).toBe(true);
  });

  it('moves a tie-breaker up and down, and saving sends the whole new order', async () => {
    const { server, app, league } = await setup();
    await move('Goal difference', 'down');
    expect(tiebreakOrder()).toEqual(['goals_for', 'goal_difference', 'wins', 'head_to_head']);
    await move('Most wins', 'up');
    expect(tiebreakOrder()).toEqual(['goals_for', 'wins', 'goal_difference', 'head_to_head']);
    expect(disabledOf('league-tiebreaks-save')).toBe(false);

    await fireEvent.press(screen.getByTestId('league-tiebreaks-save'));

    await waitFor(() => expect(server.requests(SETTINGS)).toHaveLength(1));
    expect(server.requests(SETTINGS)[0].body).toEqual({ tiebreak_order: ['goals_for', 'wins', 'goal_difference', 'head_to_head'] });
    expect(server.requests(SETTINGS)[0].idempotencyKey).toBeTruthy();
    await waitFor(() => expect(toastText()).toBe('Tie-breakers saved.'));
    // The answer's state is in the cache, the list follows it, and nothing is read a second time.
    const cached = app.client.getQueryData<{ data: { tournament: { tiebreak_order: string[] }; revision: number } }>(['league', 'state']);
    expect(cached?.data.tournament.tiebreak_order).toEqual(['goals_for', 'wins', 'goal_difference', 'head_to_head']);
    expect(cached?.data.revision).toBe(league.state.revision);
    expect(server.requests('GET /league')).toHaveLength(1);
    expect(await app.outbox().list()).toEqual([]);
    await waitFor(() => expect(tiebreakOrder()).toEqual(['goals_for', 'wins', 'goal_difference', 'head_to_head']));
    expect(disabledOf('league-tiebreaks-save')).toBe(true);
  });

  it('is not changed when it is moved back to where it was', async () => {
    await setup();
    await move('Goal difference', 'down');
    expect(disabledOf('league-tiebreaks-save')).toBe(false);
    await move('Goal difference', 'up');
    expect(tiebreakOrder()).toEqual(['goal_difference', 'goals_for', 'wins', 'head_to_head']);
    expect(disabledOf('league-tiebreaks-save')).toBe(true);
  });

  it('asks for a reason once the knockout has begun, keeps the new order meanwhile, and sends it again with the reason', async () => {
    const { server } = await setup({ knockoutStarted: true });
    await move('Goal difference', 'down');
    await fireEvent.press(screen.getByTestId('league-tiebreaks-save'));

    expect(await screen.findByText('Qualification is locked')).toBeTruthy();
    expect(screen.getByText(/The knockout games have begun/)).toBeTruthy();
    expect(disabledOf('league-reason-submit')).toBe(true);
    await fireEvent.changeText(screen.getByTestId('league-reason-field'), 'Committee decision');
    await waitFor(() => expect(disabledOf('league-reason-submit')).toBe(false));
    expect(screen.getByRole('button', { name: 'Override and save' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('league-reason-submit'));

    await waitFor(() => expect(server.requests(SETTINGS)).toHaveLength(2));
    expect(server.requests(SETTINGS)[0].body).not.toHaveProperty('override_reason');
    expect(server.requests(SETTINGS)[1].body).toEqual({
      tiebreak_order: ['goals_for', 'goal_difference', 'wins', 'head_to_head'],
      override_reason: 'Committee decision',
    });
    await waitFor(() => expect(toastText()).toBe('Tie-breakers saved.'));
  });

  it('keeps the new order when the reason sheet is closed without a reason', async () => {
    const { server } = await setup({ knockoutStarted: true });
    await move('Goal difference', 'down');
    await fireEvent.press(screen.getByTestId('league-tiebreaks-save'));
    await screen.findByText('Qualification is locked');

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByText('Qualification is locked')).toBeNull(), { timeout: 3000 });
    expect(tiebreakOrder()).toEqual(['goals_for', 'goal_difference', 'wins', 'head_to_head']);
    expect(server.requests(SETTINGS)).toHaveLength(1);
  });
});

describe('resolve a tie', () => {
  const tied = { team_ids: [1, 2], from: 2, to: 3, affects_qualification: true };

  it('says so when no team is level', async () => {
    await setup();
    expect(await screen.findByText('No teams are level right now.')).toBeTruthy();
  });

  it('orders the tied teams, asks once, and sends the team ids best first', async () => {
    const { server, app } = await setup({ ties: [tied] });
    const card = await screen.findByTestId('league-tie-1-2');
    expect(within(card).getByText('Places 2–3 · 2 teams')).toBeTruthy();
    expect(within(card).getByText('Decides qualification')).toBeTruthy();
    expect(within(screen.getByTestId('league-tie-1-2-list')).getByTestId('league-tie-1-2-list-place-1').props.children).toBe(2);

    await fireEvent.press(screen.getByRole('button', { name: 'Move Team A down' }));
    expect(
      within(screen.getByTestId('league-tie-1-2-list'))
        .getAllByTestId(/^league-tie-1-2-list-item-/)
        .map((row) => row.props.testID),
    ).toEqual(['league-tie-1-2-list-item-2', 'league-tie-1-2-list-item-1']);
    await fireEvent.press(screen.getByTestId('league-tie-1-2-approve'));

    expect(await screen.findByText('Approve this order?')).toBeTruthy();
    expect(screen.getByText('2. Team B   3. Team A')).toBeTruthy();
    expect(server.requests(TIES)).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Approve order' }));

    await waitFor(() => expect(server.requests(TIES)).toHaveLength(1));
    expect(server.requests(TIES)[0].body).toEqual({ order: [2, 1] });
    await waitFor(() => expect(toastText()).toBe('Tie order approved.'));
    expect(app.client.getQueryData(['league', 'state'])).toBeDefined();
    expect(server.requests('GET /league')).toHaveLength(1);
  });

  it('sends nothing when the question is answered with Cancel', async () => {
    const { server } = await setup({ ties: [tied] });
    await fireEvent.press(await screen.findByTestId('league-tie-1-2-approve'));
    await screen.findByText('Approve this order?');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Approve this order?')).toBeNull());
    expect(server.requests(TIES)).toHaveLength(0);
  });

  it('asks for a reason once the knockout has begun, then sends the order again with it', async () => {
    const { server } = await setup({ ties: [tied], knockoutStarted: true });
    await fireEvent.press(await screen.findByTestId('league-tie-1-2-approve'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Approve order' }));

    expect(await screen.findByText('Qualification is locked')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('league-reason-field'), 'Drawn by lots');
    await waitFor(() => expect(disabledOf('league-reason-submit')).toBe(false));
    await fireEvent.press(screen.getByTestId('league-reason-submit'));

    await waitFor(() => expect(server.requests(TIES)).toHaveLength(2));
    expect(server.requests(TIES)[1].body).toEqual({ order: [1, 2], override_reason: 'Drawn by lots' });
  });
});

describe('reseed', () => {
  /** The ink colour of an action row of the open action sheet. */
  const inkOfAction = (index: number): unknown => {
    const row = screen.getByTestId(`action-sheet-action-${index}`);
    return StyleSheet.flatten(within(row).getAllByText(/./)[0].props.style).color;
  };

  it('asks a destructive question first, and then for a reason of at least 5 characters', async () => {
    const { server } = await setup({ leagueComplete: true, ties: [{ team_ids: [1, 2], from: 2, to: 3 }] });
    await fireEvent.press(await screen.findByTestId('league-reseed'));

    expect(await screen.findByText('Reseed the knockout games?')).toBeTruthy();
    expect(screen.getByText(/Any knockout game whose teams change loses its result/)).toBeTruthy();
    const destructiveInk = inkOfAction(0);
    expect(server.requests(RESEED)).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('Why reseed the knockout?')).toBeTruthy();
    expect(disabledOf('league-reason-submit')).toBe(true);
    await fireEvent.changeText(screen.getByTestId('league-reason-field'), 'Fin');
    expect(disabledOf('league-reason-submit')).toBe(true);
    await fireEvent.changeText(screen.getByTestId('league-reason-field'), 'Final table checked');
    await waitFor(() => expect(disabledOf('league-reason-submit')).toBe(false));
    await fireEvent.press(screen.getByTestId('league-reason-submit'));

    await waitFor(() => expect(server.requests(RESEED)).toHaveLength(1));
    expect(server.requests(RESEED)[0].body).toEqual({ confirm: true, reason: 'Final table checked' });
    expect(server.requests(RESEED)[0].idempotencyKey).toBeTruthy();
    await waitFor(() => expect(toastText()).toBe('Knockout seeded from the final table.'));

    // The question of a reseed is drawn in the destructive ink, unlike an ordinary confirm.
    await fireEvent.press(screen.getByTestId('league-tie-1-2-approve'));
    await screen.findByText('Approve this order?');
    expect(inkOfAction(0)).not.toEqual(destructiveInk);
  });

  it('sends nothing when the question is answered with Cancel', async () => {
    const { server } = await setup();
    await fireEvent.press(await screen.findByTestId('league-reseed'));
    await screen.findByText('Reseed the knockout games?');
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await waitFor(() => expect(screen.queryByText('Reseed the knockout games?')).toBeNull());
    expect(screen.queryByText('Why reseed the knockout?')).toBeNull();
    expect(server.requests(RESEED)).toHaveLength(0);
  });

  it('shows the server\'s message when it is not ready (409 not_ready), once, and closes the reason sheet', async () => {
    const { server } = await setup({ leagueComplete: false });
    expect(await screen.findByText(/The league is still being played/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('league-reseed'));
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
    await fireEvent.changeText(await screen.findByTestId('league-reason-field'), 'Final table checked');
    await waitFor(() => expect(disabledOf('league-reason-submit')).toBe(false));
    await fireEvent.press(screen.getByTestId('league-reason-submit'));

    expect(await screen.findByText('Not ready to reseed')).toBeTruthy();
    expect(await screen.findByText('Finish all 15 league matches before seeding the knockout.')).toBeTruthy();
    expect(server.requests(RESEED)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText('Why reseed the knockout?')).toBeNull(), { timeout: 3000 });

    // "Dismiss" clears the note.
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Not ready to reseed')).toBeNull();
  });
});

describe('focus', () => {
  const tied = { team_ids: [1, 2], from: 2, to: 3, affects_qualification: true };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** Spies on where screen reader focus is sent: answers the test IDs of the views it was sent to. */
  function watchFocus() {
    const asked: { props?: { testID?: string } }[] = [];
    jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => {
      if (node) asked.push(node as { props?: { testID?: string } });
      return node ? 7 : null;
    });
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    return {
      focus,
      reset: () => {
        focus.mockClear();
        asked.length = 0;
      },
      sentTo: (testID: string) => asked.some((node) => node.props?.testID === testID),
    };
  }

  it('returns to "Save tie-breakers" when the reason sheet is closed', async () => {
    const watch = watchFocus();
    await setup({ knockoutStarted: true });
    await move('Goal difference', 'down');
    await fireEvent.press(screen.getByTestId('league-tiebreaks-save'));
    await screen.findByText('Qualification is locked');
    watch.reset();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(watch.focus).toHaveBeenCalledWith(7));
    expect(watch.sentTo('league-tiebreaks-save')).toBe(true);
  });

  it('returns to "Approve this order" when its question is answered with Cancel', async () => {
    const watch = watchFocus();
    await setup({ ties: [tied] });
    await fireEvent.press(await screen.findByTestId('league-tie-1-2-approve'));
    await screen.findByText('Approve this order?');
    watch.reset();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(watch.focus).toHaveBeenCalledWith(7));
    expect(watch.sentTo('league-tie-1-2-approve')).toBe(true);
  });

  it('returns to "Approve this order" when the reason sheet of a tie is closed', async () => {
    const watch = watchFocus();
    await setup({ ties: [tied], knockoutStarted: true });
    await fireEvent.press(await screen.findByTestId('league-tie-1-2-approve'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Approve order' }));
    await screen.findByText('Qualification is locked');
    watch.reset();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(watch.focus).toHaveBeenCalledWith(7));
    expect(watch.sentTo('league-tie-1-2-approve')).toBe(true);
  });
});
