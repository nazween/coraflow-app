/**
 * The Freedom Menu screen through the harness: a stand-in portal that serves the price list, the real screen, the real kit. One
 * group for each promise of the plan (wave A section 3.6, parity row FM-01): what the list shows, search, category, the two
 * together, the empty match, the states of a list screen, and how a row reads to a screen reader.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { formatDate } from '@/lib/format';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import { FOOTNOTE, FreedomMenuScreen } from '../screens/FreedomMenuScreen';
import { CAPS, ITEMS, answer, installMenuRoute, recently } from '../testing/portal';

beforeEach(() => resetNetMonitor());

function portal(body = answer()): FakeServer {
  const server = createFakeServer();
  installMenuRoute(server, body);
  return server;
}

async function open(server: FakeServer, options: { caps?: string[] } = {}) {
  return renderWithApp(<FreedomMenuScreen />, { session: 'employee', caps: options.caps ?? CAPS, server });
}

const search = async (text: string) => fireEvent.changeText(await screen.findByTestId('freedom-menu-search'), text);
const rowIds = () => screen.queryAllByTestId(/^freedom-menu-row-/).map((node) => node.props.testID as string);

describe('what the screen shows', () => {
  it('has the large title, the updated line, the search field, the chips, the rows and the footnote', async () => {
    const date = recently();
    const server = portal(answer({ updated_at: date }));
    await open(server);

    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(screen.getAllByText('Freedom Menu').length).toBeGreaterThan(0);
    expect(screen.getByText(`Freedom Shop prices (USD) · updated ${formatDate(date, { year: 'auto' })}`)).toBeTruthy();
    expect(screen.getByTestId('freedom-menu-search')).toBeTruthy();
    expect(screen.getByTestId('freedom-menu-categories')).toBeTruthy();
    expect(screen.getByTestId('freedom-menu-footnote')).toBeTruthy();
    expect(screen.getByText(FOOTNOTE)).toBeTruthy();
    expect(FOOTNOTE).toBe('Prices are set by Finance and may change. Pay at the Freedom Shop counter.');
  });

  it('reads the price list once, from GET /freedom-menu', async () => {
    const server = portal();
    await open(server);
    await screen.findByText('Water 500 ml');

    expect(server.requests('GET /freedom-menu')).toHaveLength(1);
  });

  it('puts the name on the first line, "unit · #article" under it and the price at the right as $12.50', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    const row = screen.getByTestId('freedom-menu-row-4');
    expect(within(row).getByText('Water 500 ml')).toBeTruthy();
    expect(within(row).getByText('bottle · #1042')).toBeTruthy();
    expect(within(row).getByText('$2.50')).toBeTruthy();
    expect(within(screen.getByTestId('freedom-menu-row-5')).getByText('$12.50')).toBeTruthy();
    expect(within(screen.getByTestId('freedom-menu-row-10')).getByText('$0.50')).toBeTruthy();
  });

  it('draws every price right-aligned in equal-width digits, so the prices make one column', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    for (const price of ['$2.50', '$12.50', '$0.50']) {
      const style = StyleSheet.flatten(screen.getByText(price).props.style);
      expect(style.fontVariant).toContain('tabular-nums');
      expect(style.textAlign).toBe('right');
    }
  });

  it('keeps the order of the server', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    expect(rowIds()).toEqual(ITEMS.map((item) => `freedom-menu-row-${item.id}`));
  });

  it('has "All" first, then each category, each with its count', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    const chips = within(screen.getByTestId('freedom-menu-categories')).getAllByRole('radio');
    expect(chips.map((chip) => chip.props.accessibilityLabel)).toEqual(['All, 10', 'Beverage, 4', 'Food, 4', 'Snacks, 2']);
    expect(chips[0].props.accessibilityState).toMatchObject({ checked: true });
    expect(chips[1].props.accessibilityState).toMatchObject({ checked: false });
  });

  it('names the number of articles in the search field', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    expect(screen.getByPlaceholderText('Search 10 items')).toBeTruthy();
    expect(screen.getByLabelText('Search the Freedom Menu')).toBeTruthy();
  });

  it('draws no chips when there is only one category: there is nothing to choose between', async () => {
    const items = ITEMS.filter((item) => item.category === 'Food');
    await open(portal(answer({ items, categories: [{ name: 'Food', icon: 'restaurant', count: 4 }] })));
    await screen.findByText('Fish Curry');

    expect(screen.queryByTestId('freedom-menu-categories')).toBeNull();
    expect(screen.getByTestId('freedom-menu-search')).toBeTruthy();
  });

  it('lists an article with no category, unit or article number, and one with a price of zero', async () => {
    await open(
      portal(
        answer({
          categories: null,
          items: [
            { id: 31, category: null, article_no: null, name: 'Test Plain Item', unit: null, price: '0' },
            { id: 32, category: 'Beverage', article_no: 77, name: 'Test Tea', unit: null, price: 1.5 },
          ],
        }),
      ),
    );

    expect(await screen.findByText('Test Plain Item')).toBeTruthy();
    expect(within(screen.getByTestId('freedom-menu-row-31')).getByText('$0.00')).toBeTruthy();
    expect(within(screen.getByTestId('freedom-menu-row-32')).getByText('#77')).toBeTruthy();
    expect(screen.getByLabelText('Test Tea, article 77, 1 dollar 50')).toBeTruthy();
    expect(screen.getByLabelText('Test Plain Item, 0 dollars')).toBeTruthy();
    // "Other" and "Beverage": two categories, so the chips are there.
    expect(screen.getByRole('radio', { name: 'Other, 1' })).toBeTruthy();
  });
});

describe('how a row reads', () => {
  it('is one sentence for a screen reader: name, unit, article, price', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    expect(screen.getByLabelText('Water 500 ml, bottle, article 1042, 2 dollars 50')).toBeTruthy();
    expect(screen.getByLabelText('Chicken Sandwich, plate, article 2001, 12 dollars 50')).toBeTruthy();
    expect(screen.getByLabelText('Peanuts, pack, article 3010, 50 cents')).toBeTruthy();
    expect(screen.getByLabelText('Candy Bar, piece, article 3001, 1 dollar')).toBeTruthy();
  });

  it('is not a button: it has no button role and pressing it opens nothing', async () => {
    const app = await open(portal());
    await screen.findByText('Water 500 ml');

    const row = screen.getByTestId('freedom-menu-row-4');
    expect(within(row).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByLabelText('Water 500 ml, bottle, article 1042, 2 dollars 50').props.accessibilityRole).not.toBe('button');

    await fireEvent.press(row);
    await fireEvent.press(within(row).getByText('Water 500 ml'));
    expect(app.router?.push).not.toHaveBeenCalled();
    expect(app.router?.navigate).not.toHaveBeenCalled();
  });
});

describe('search', () => {
  it('matches the name without regard to case', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await search('WaTeR');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-4']));
    expect(screen.queryByText('Cola 330 ml')).toBeNull();
  });

  it('matches the unit', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await search('PLATE');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-5', 'freedom-menu-row-6']));
  });

  it('matches the article number, also written with the # the row shows', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await search('1042');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-4']));
    await search('#2001');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-5']));
  });

  it('says how many articles it kept, and nothing when the field is empty', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');
    expect(screen.getByTestId('freedom-menu-count').props.children).toBe('');

    await search('plate');
    expect(await screen.findByText('2 of 10 items')).toBeTruthy();

    await search('');
    await waitFor(() => expect(screen.getByTestId('freedom-menu-count').props.children).toBe(''));
    expect(rowIds()).toHaveLength(10);
  });

  it('does not ask the server again', async () => {
    const server = portal();
    await open(server);
    await screen.findByText('Water 500 ml');

    await search('water');
    await search('cola');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-1']));
    expect(server.requests('GET /freedom-menu')).toHaveLength(1);
  });
});

describe('category', () => {
  it('shows the articles of the chip that is pressed, and all of them again for "All"', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await fireEvent.press(screen.getByRole('radio', { name: 'Snacks, 2' }));
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-9', 'freedom-menu-row-10']));
    expect(screen.getByRole('radio', { name: 'Snacks, 2' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'All, 10' }).props.accessibilityState).toMatchObject({ checked: false });

    await fireEvent.press(screen.getByRole('radio', { name: 'Food, 4' }));
    await waitFor(() => expect(rowIds()).toHaveLength(4));
    expect(screen.queryByText('Peanuts')).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'All, 10' }));
    await waitFor(() => expect(rowIds()).toHaveLength(10));
  });

  it('keeps the counts of the chips while a search is on', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await search('plate');
    await waitFor(() => expect(rowIds()).toHaveLength(2));
    expect(screen.getByRole('radio', { name: 'Beverage, 4' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All, 10' })).toBeTruthy();
  });
});

describe('search and category together', () => {
  it('searches inside the chosen category', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await fireEvent.press(screen.getByRole('radio', { name: 'Food, 4' }));
    await search('plate');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-5', 'freedom-menu-row-6']));
    expect(screen.getByText('2 of 4 items')).toBeTruthy();

    // A word that is in another category only.
    await search('water');
    expect(await screen.findByTestId('freedom-menu-no-match')).toBeTruthy();
  });

  it('keeps the search when the category changes, and the category when the search changes', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await search('30');
    await waitFor(() => expect(rowIds()).toHaveLength(4));
    await fireEvent.press(screen.getByRole('radio', { name: 'Snacks, 2' }));
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-9', 'freedom-menu-row-10']));
    expect(screen.getByTestId('freedom-menu-search').props.value).toBe('30');

    await search('3010');
    await waitFor(() => expect(rowIds()).toEqual(['freedom-menu-row-10']));
    expect(screen.getByRole('radio', { name: 'Snacks, 2' }).props.accessibilityState).toMatchObject({ checked: true });
  });
});

describe('no match', () => {
  it('says so, keeps the search field and the footnote, and "Clear search" brings the list back', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await search('pizza');
    const empty = await screen.findByTestId('freedom-menu-no-match');
    expect(within(empty).getByText('No items match “pizza”')).toBeTruthy();
    expect(rowIds()).toEqual([]);
    expect(screen.getByTestId('freedom-menu-search').props.value).toBe('pizza');
    expect(screen.getByText(FOOTNOTE)).toBeTruthy();
    expect(screen.getByTestId('freedom-menu-categories')).toBeTruthy();

    await fireEvent.press(within(empty).getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(rowIds()).toHaveLength(10));
    expect(screen.getByTestId('freedom-menu-search').props.value).toBe('');
    expect(screen.queryByTestId('freedom-menu-no-match')).toBeNull();
  });

  it('names the category when it is the category that has nothing, and clearing the search keeps the category', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await fireEvent.press(screen.getByRole('radio', { name: 'Snacks, 2' }));
    await search('water');
    const empty = await screen.findByTestId('freedom-menu-no-match');
    expect(within(empty).getByText('Nothing in Snacks matches. Try another word, or choose All.')).toBeTruthy();

    await fireEvent.press(within(empty).getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(rowIds()).toHaveLength(2));
    expect(screen.getByRole('radio', { name: 'Snacks, 2' }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('is cleared by the small x of the search field as well', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    await search('pizza');
    await screen.findByTestId('freedom-menu-no-match');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Clear search' })[0]);
    await waitFor(() => expect(rowIds()).toHaveLength(10));
  });
});

describe('the states of a list screen', () => {
  it('shows a skeleton with the footprint of the rows while it loads, then the list', async () => {
    const server = createFakeServer();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/freedom-menu', async () => {
      await held;
      return ok(answer());
    });
    await open(server);

    expect(await screen.findByTestId('freedom-menu-skeleton')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    // The title and the line under it are already there; the search and the chips wait for the data.
    expect(screen.getByText('Freedom Shop prices (USD)')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-search')).toBeNull();
    expect(screen.queryByTestId('freedom-menu-footnote')).toBeNull();

    release();
    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-skeleton')).toBeNull();
  });

  it('says there are no prices yet when the list is empty, with no search or chips', async () => {
    await open(portal(answer({ items: [], categories: [] })));

    expect(await screen.findByTestId('freedom-menu-empty')).toBeTruthy();
    expect(screen.getByText('No prices yet')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-search')).toBeNull();
    expect(screen.getByText(FOOTNOTE)).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the list when it is pressed', async () => {
    const server = portal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /freedom-menu', times: 4 });
    await open(server);

    expect(await screen.findByTestId('freedom-menu-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load the price list")).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-skeleton')).toBeNull();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-error')).toBeNull();
  });

  it('treats an answer that breaks the contract as a failed load', async () => {
    const server = createFakeServer();
    server.get('/freedom-menu', () => ok({ items: 'none' }));
    await open(server);

    expect(await screen.findByTestId('freedom-menu-error')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-footnote')).toBeNull();
  });

  it('treats a list whose every row cannot be drawn as a failed load, not as "No prices yet"', async () => {
    const server = createFakeServer();
    server.get('/freedom-menu', () => ok({ items: [{ id: 1, price: '1.00' }, { id: 2, name: '  ', price: '2.00' }] }));
    await open(server);

    expect(await screen.findByTestId('freedom-menu-error')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-empty')).toBeNull();
  });

  it('leaves out a row that cannot be drawn and lists the rest', async () => {
    const broken = { id: 40, category: 'Snacks', article_no: null, name: '   ', unit: null, price: '1.00' };
    await open(portal(answer({ items: [...ITEMS, broken] })));

    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-error')).toBeNull();
    expect(screen.queryByTestId('freedom-menu-row-40')).toBeNull();
    // The total counts the rows that are drawn, not the eleven the server sent.
    expect(screen.getByPlaceholderText('Search 10 items')).toBeTruthy();
  });

  it('says the person has no access on a 403, with no "Try again"', async () => {
    const server = createFakeServer();
    server.get('/freedom-menu', forbidden());
    await open(server);

    expect(await screen.findByTestId('freedom-menu-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Go back' })).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-search')).toBeNull();
    // No "updated" line for a person who may not see the list.
    expect(screen.queryByText('Freedom Shop prices (USD)')).toBeNull();
  });

  it('says the person has no access, and asks the server for nothing, without freedom_menu.access', async () => {
    const server = portal();
    await open(server, { caps: ['freedom_menu.menu'] });

    expect(await screen.findByTestId('freedom-menu-forbidden')).toBeTruthy();
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);

    // Not even a pull to refresh asks.
    await act(async () => {
      screen.getByTestId('freedom-menu-list').props.refreshControl.props.onRefresh();
    });
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);
    expect(screen.getByTestId('freedom-menu-list').props.refreshControl.props.refreshing).toBe(false);
  });

  it('draws its own Back button', async () => {
    await open(portal());
    await screen.findByText('Water 500 ml');

    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  });
});
