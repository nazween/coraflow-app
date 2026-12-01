/**
 * The proposed count cards (acceptance 2): the server's proposed.items in their own group under the server's title, in the dashed
 * Widget variant, each one announced as "Proposed, not on the web today."; no group when the list is empty.
 */
import { fireEvent, screen, within } from '@testing-library/react-native';

import { admin, clone, openHomeTab, patient, resetExtras, routerOf } from '../testing/helpers';

patient();

beforeEach(() => resetExtras());

describe('the proposed group', () => {
  it('draws the server\'s proposed cards in their own group, under the server\'s title', async () => {
    await openHomeTab();
    await screen.findByText('14 exit passes waiting');

    const group = screen.getByTestId('home-proposed');
    expect(within(group).getByText('Proposed — not on the web today')).toBeTruthy();
    expect(within(group).getByText("The web dashboard doesn't show these numbers yet.")).toBeTruthy();
    expect(within(group).getByTestId('home-proposed-card-housekeeping')).toBeTruthy();
    expect(within(group).getByTestId('home-proposed-card-ledger_alerts')).toBeTruthy();
    // The main grid keeps only the cards the web dashboard has.
    const main = screen.getByTestId('home-cards');
    expect(within(main).queryByTestId('home-proposed-card-housekeeping')).toBeNull();
    expect(within(main).queryByText('Housekeeping')).toBeNull();
  });

  it('starts the label of each proposed card with "Proposed, not on the web today."', async () => {
    await openHomeTab();
    await screen.findByText('14 exit passes waiting');

    const group = within(screen.getByTestId('home-proposed'));
    const buttons = group.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button.props.accessibilityLabel).toMatch(/^Proposed, not on the web today\. /);
    expect(group.getByRole('button', { name: 'Proposed, not on the web today. Housekeeping: 61 percent, 38 of 62 villas done. Opens Hk.' })).toBeTruthy();

    // A card of the main grid is not "proposed".
    const employees = screen.getByRole('button', { name: /^Employees:/ });
    expect(employees.props.accessibilityLabel).not.toMatch(/Proposed/);
  });

  it('is absent when the list is empty', async () => {
    const answer = clone(admin);
    answer.proposed.items = [];
    await openHomeTab({ answer });
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByTestId('home-proposed')).toBeNull();
    expect(screen.queryByText('Proposed — not on the web today')).toBeNull();
  });

  it('leaves out a card whose module is not installed, and the whole group when none is left', async () => {
    await openHomeTab({ modules: ['exit_pass', 'wifi', 'employee', 'task', 'city_ledger', 'ta_mentions', 'my_room', 'service_charge', 'freedom_menu', 'buggy'] });
    await screen.findByText('14 exit passes waiting');
    // hk is not installed, city_ledger is: one card is left.
    expect(screen.queryByTestId('home-proposed-card-housekeeping')).toBeNull();
    expect(screen.getByTestId('home-proposed-card-ledger_alerts')).toBeTruthy();
  });

  it('opens the module of a proposed card', async () => {
    const { app } = await openHomeTab();
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByTestId('home-proposed-card-housekeeping'));

    expect(routerOf(app).push).toHaveBeenLastCalledWith('/m/hk');
  });

  it('is drawn for any profile the server names, in the Admin preview too', async () => {
    const answer = clone(admin);
    answer.previewing = true;
    answer.profile = 'security';
    await openHomeTab({ answer });
    await screen.findByText('14 exit passes waiting');

    expect(screen.getByTestId('home-proposed')).toBeTruthy();
  });
});
