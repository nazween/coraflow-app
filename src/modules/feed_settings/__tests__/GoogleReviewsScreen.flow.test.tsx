import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Share } from 'react-native';

import { apiError, busy, reply } from '@/testing';
import { confirm } from '@/ui/overlays/confirm';
import { sheetStore } from '@/ui/overlays/overlayStore';

import { GoogleReviewsScreen } from '../screens/GoogleReviewsScreen';
import { BASE } from '../testing/fakeFeedSettings';
import { renderFeedScreen } from '../testing/render';

jest.mock('@/ui/overlays/confirm', () => ({ confirm: jest.fn() }));

const TOKEN_ROUTE = `POST ${BASE}/google-reviews/token`;
const ENABLE_ROUTE = `PUT ${BASE}/google-reviews`;
const mockConfirm = confirm as jest.Mock;

const makeTokenButton = () => screen.getByRole('button', { name: 'New import token' });

/** Every place a token could leak to from a screen: console output, and anything the query cache holds. */
function watchConsole() {
  return (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method));
}

const cleanups: (() => void)[] = [];
const onTestEnd = (task: () => void) => cleanups.push(task);

beforeEach(() => {
  mockConfirm.mockReset();
});

afterEach(() => {
  for (const task of cleanups.splice(0)) task();
});

describe('the scraper switch', () => {
  it('shows the state, and the switch saves as it is flipped', async () => {
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('switch', { name: 'Enabled' });
    expect(screen.getByRole('switch', { name: 'Enabled' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByText('Key saved')).toBeTruthy();

    await fireEvent.press(screen.getByRole('switch', { name: 'Enabled' }));
    await waitFor(() => expect(app.server.applied(ENABLE_ROUTE)).toHaveLength(1));

    expect(app.server.requests(ENABLE_ROUTE)[0].body).toEqual({ enabled: true });
    expect(app.server.requests(ENABLE_ROUTE)[0].idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Enabled' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(app.fake.state.google_reviews.enabled).toBe(true);
  });

  it('springs back and says so when the save fails', async () => {
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('switch', { name: 'Enabled' });
    app.server.failNext(busy(), { match: ENABLE_ROUTE, times: 1 });

    await fireEvent.press(screen.getByRole('switch', { name: 'Enabled' }));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Enabled' }).props.accessibilityState).toMatchObject({ checked: false }),
    );
  });

  it('says "No key" when the scraper has no token yet', async () => {
    await renderFeedScreen(<GoogleReviewsScreen />, {
      setup: (_server, fake) => {
        fake.state.google_reviews.token_configured = false;
      },
    });
    expect(await screen.findByText('No key')).toBeTruthy();
  });
});

describe('a new import token', () => {
  it('asks first, then shows the token once with a Copy button', async () => {
    mockConfirm.mockResolvedValue(true);
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('button', { name: 'New import token' });
    expect(screen.queryByTestId('import-token')).toBeNull();

    await fireEvent.press(makeTokenButton());

    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Make a new import token?', confirmLabel: 'Make new token', destructive: true }),
    );
    expect(mockConfirm.mock.calls[0][0].message).toContain('The old token stops working at once');
    const token = await screen.findByTestId('import-token');
    expect(token.props.children).toBe(app.fake.nextToken);
    expect(token.props.selectable).toBe(true);
    expect(app.server.requests(TOKEN_ROUTE)).toHaveLength(1);
    expect(app.server.requests(TOKEN_ROUTE)[0].idempotencyKey).toBeTruthy();
    expect(screen.getByText('New import token', { exact: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Copy' }));
    expect(share).toHaveBeenCalledWith({ message: app.fake.nextToken });
  });

  it('asks nothing of the server when the person says no', async () => {
    mockConfirm.mockResolvedValue(false);
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('button', { name: 'New import token' });

    await fireEvent.press(makeTokenButton());
    await act(async () => undefined);

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(app.server.requests(TOKEN_ROUTE)).toHaveLength(0);
    expect(screen.queryByTestId('import-token')).toBeNull();
  });

  it('is gone when the sheet closes: not on screen, not in the query cache, not in any log', async () => {
    const logs = watchConsole();
    onTestEnd(() => logs.forEach((spy) => spy.mockRestore()));
    mockConfirm.mockResolvedValue(true);
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('button', { name: 'New import token' });

    await fireEvent.press(makeTokenButton());
    await screen.findByTestId('import-token');

    // While the sheet shows it, the token is in the sheet and nowhere else.
    const cacheText = () =>
      JSON.stringify(
        app.client
          .getQueryCache()
          .getAll()
          .map((query) => ({ key: query.queryKey, data: query.state.data, meta: query.meta })),
      ) + JSON.stringify(app.client.getMutationCache().getAll().map((mutation) => mutation.state));
    expect(cacheText()).not.toContain(app.fake.nextToken);

    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('import-token')).toBeNull());
    expect(screen.queryByText(app.fake.nextToken)).toBeNull();

    expect(cacheText()).not.toContain(app.fake.nextToken);
    for (const spy of logs) {
      for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(app.fake.nextToken);
    }
    // The overview and this screen both say a token exists now, without holding it.
    expect(screen.getByText('Key saved')).toBeTruthy();
  });

  it('is gone when the sheet is closed the other way too (it is dropped from the screen state)', async () => {
    mockConfirm.mockResolvedValue(true);
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('button', { name: 'New import token' });
    await fireEvent.press(makeTokenButton());
    await screen.findByTestId('import-token');

    await fireEvent.press(screen.getByLabelText('Close'));
    await waitFor(() => expect(screen.queryByTestId('import-token')).toBeNull());
    expect(screen.queryByText(app.fake.nextToken)).toBeNull();
  });

  it('hands the sheet the "New import token" button, so screen reader focus goes back there when it closes', async () => {
    mockConfirm.mockResolvedValue(true);
    await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('button', { name: 'New import token' });

    await fireEvent.press(makeTokenButton());
    await screen.findByTestId('import-token');

    // The test renderer has no native views, so the focus call itself cannot be seen here (the Sheet's own tests cover
    // it); what this screen owns is the opener it gives the sheet.
    const opener = sheetStore.get().entry?.opener as { current?: { props?: { testID?: string } } | null } | undefined;
    expect(opener?.current?.props?.testID).toBe('new-import-token');
  });

  it('a second press makes a new token and shows that one, never the first again', async () => {
    mockConfirm.mockResolvedValue(true);
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('button', { name: 'New import token' });
    const first = app.fake.nextToken;
    await fireEvent.press(makeTokenButton());
    await screen.findByTestId('import-token');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('import-token')).toBeNull());

    app.fake.nextToken = 'c'.repeat(64);
    await fireEvent.press(makeTokenButton());

    expect((await screen.findByTestId('import-token')).props.children).toBe('c'.repeat(64));
    expect(screen.queryByText(first)).toBeNull();
    expect(app.server.requests(TOKEN_ROUTE)).toHaveLength(2);
    expect(app.server.requests(TOKEN_ROUTE)[0].idempotencyKey).not.toBe(app.server.requests(TOKEN_ROUTE)[1].idempotencyKey);
  });

  it('says so, and shows no sheet, when the answer was a replay with no token', async () => {
    mockConfirm.mockResolvedValue(true);
    await renderFeedScreen(<GoogleReviewsScreen />, {
      setup: (server) => server.post(`${BASE}/google-reviews/token`, reply(200, { data: null, meta: { replayed: true, refetch: true } })),
    });
    await screen.findByRole('button', { name: 'New import token' });

    await fireEvent.press(makeTokenButton());

    expect(await screen.findByText('That token was already shown once. Make a new one.')).toBeTruthy();
    expect(screen.queryByTestId('import-token')).toBeNull();
  });

  it('says why when the server could not make a token, and shows no sheet', async () => {
    mockConfirm.mockResolvedValue(true);
    await renderFeedScreen(<GoogleReviewsScreen />, {
      setup: (server) => server.post(`${BASE}/google-reviews/token`, apiError('server_error', 'The token could not be saved.', 500)),
    });
    await screen.findByRole('button', { name: 'New import token' });

    await fireEvent.press(makeTokenButton());

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByTestId('import-token')).toBeNull();
  });

  it('needs a connection', async () => {
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('button', { name: 'New import token' });
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(makeTokenButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(makeTokenButton());
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(app.server.requests(TOKEN_ROUTE)).toHaveLength(0);
  });
});

describe('what is kept', () => {
  it('keeps the scraper query off the disk, and holds nothing but the two fields', async () => {
    const app = await renderFeedScreen(<GoogleReviewsScreen />);
    await screen.findByRole('switch', { name: 'Enabled' });

    const query = app.client.getQueryCache().find({ queryKey: ['feed_settings', 'google_reviews'] });
    expect(query?.meta).toEqual({ persist: false });
    expect((query?.state.data as { data: unknown }).data).toEqual({ enabled: false, token_configured: true });
  });
});

describe('without the capability', () => {
  it('shows no switch and no button, and asks for nothing', async () => {
    const app = await renderFeedScreen(<GoogleReviewsScreen />, { caps: [] });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New import token' })).toBeNull();
    expect(app.server.requests(`GET ${BASE}/google-reviews`)).toHaveLength(0);
  });
});
