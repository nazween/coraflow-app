/**
 * Card retry (acceptance 3): a card in state "error" is pressed, GET /home/cards/{id} runs, and that card is replaced in the
 * cached summary. A second failure keeps the error state and shows a toast.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { apiError, ok } from '@/testing';
import { errorSentence } from '@/ui';

import { settleInterruptedRetries, stillFailingMessage } from '../cardRetry';
import { homeSummaryKey } from '../../keys';
import type { HomeData } from '../../types';

import { admin, clone, openHomeTab, patient, resetExtras, routerOf } from '../testing/helpers';

patient();

beforeEach(() => resetExtras());

const FAILED = { state: 'error', value: null, display: '–', caption: '' } as const;

/** An answer with the City ledger card (main grid) and the Housekeeping card (proposed group) both failed. */
function withFailedCards() {
  const answer = clone(admin);
  Object.assign(answer.cards.items[2], FAILED);
  Object.assign(answer.proposed.items[0], FAILED, { progress: null });
  return answer;
}

/** What the server answers for a card that works again. */
const ledgerOk = {
  id: 'city_ledger',
  label: 'City ledger',
  kind: 'money',
  value: 51.2,
  display: '$51.20',
  caption: 'this period',
  icon: 'book',
  module: 'city_ledger',
  route: '/m/city_ledger',
  proposed: false,
  state: 'ok',
  progress: null,
  tone: 'default',
};
const housekeepingOk = {
  id: 'housekeeping',
  label: 'Housekeeping',
  kind: 'percent',
  value: 61,
  display: '61%',
  caption: '38 of 62 villas done',
  icon: 'hk',
  module: 'hk',
  route: '/m/hk',
  proposed: true,
  state: 'ok',
  progress: 0.61,
  tone: 'default',
};

const cached = (app: { client: { getQueryData: (key: readonly unknown[]) => unknown } }) =>
  (app.client.getQueryData(homeSummaryKey()) as { data: HomeData }).data;
const ledgerCard = (app: Parameters<typeof cached>[0]) => cached(app).cards.items.find((card) => card.id === 'city_ledger');

const FAILED_LABEL = "City ledger: couldn't load. Tap to try again.";

describe('a card that came back in state "error"', () => {
  it('asks for that card alone and replaces it in the cached summary', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.get('/home/cards/:id', (request) => ok(request.params.id === 'city_ledger' ? ledgerOk : housekeepingOk));
    await screen.findByText('14 exit passes waiting');
    expect(ledgerCard(app)?.state).toBe('error');

    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));

    await waitFor(() => expect(ledgerCard(app)).toMatchObject({ state: 'ok', value: 51.2, display: '$51.20' }));
    expect(server.requests('GET /home/cards/:id').map((entry) => entry.path)).toEqual(['/home/cards/city_ledger']);
    // The screen shows it, and the other failed card was left alone.
    expect(await screen.findByRole('button', { name: /^City ledger: \$51\.20, this period\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Proposed, not on the web today\. Housekeeping: couldn't load/ })).toBeTruthy();
    // The rest of the summary is as it was: no second GET /home.
    expect(server.requests('GET /home')).toHaveLength(1);
    expect(cached(app).cards.items.map((card) => card.id)).toEqual(['employees', 'my_tasks', 'city_ledger', 'reviews']);
  });

  it('shows the card as loading while the call runs', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/home/cards/:id', async () => {
      await held;
      return ok(ledgerOk);
    });
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));
    const busy = await screen.findByLabelText('City ledger: loading.');
    // The card on its way is not a button: a second tap neither asks again nor opens the card's module.
    expect(screen.queryByRole('button', { name: 'City ledger: loading.' })).toBeNull();
    expect(ledgerCard(app)).toMatchObject({ state: 'loading', route: null });
    await fireEvent.press(busy);
    expect(routerOf(app).push).not.toHaveBeenCalled();
    release();

    await waitFor(() => expect(ledgerCard(app)?.state).toBe('ok'));
    // The answer brings the route back.
    expect(ledgerCard(app)?.route).toBe('/m/city_ledger');
    expect(server.requests('GET /home/cards/:id')).toHaveLength(1);
    expect(routerOf(app).push).not.toHaveBeenCalled();
  });

  it('keeps a proposed card that is on its way from opening its module', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/home/cards/:id', async () => {
      await held;
      return ok(housekeepingOk);
    });
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: "Proposed, not on the web today. Housekeeping: couldn't load. Tap to try again." }));
    const busy = await screen.findByLabelText('Proposed, not on the web today. Housekeeping: loading.');
    expect(screen.queryByRole('button', { name: 'Proposed, not on the web today. Housekeeping: loading.' })).toBeNull();
    await fireEvent.press(busy);
    release();

    await waitFor(() => expect(cached(app).proposed.items[0]).toMatchObject({ state: 'ok', route: '/m/hk' }));
    expect(server.requests('GET /home/cards/:id')).toHaveLength(1);
    expect(routerOf(app).push).not.toHaveBeenCalled();
  });

  it('puts the route back when the retry fails', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.get('/home/cards/:id', apiError('server_error', 'Server error', 500));
    await screen.findByText('14 exit passes waiting');
    const route = ledgerCard(app)?.route;

    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));

    await screen.findByText(errorSentence({ code: 'server_error', status: 500, message: 'Server error' }));
    expect(ledgerCard(app)).toMatchObject({ state: 'error', route });
  });

  it('retries a proposed card the same way', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.get('/home/cards/:id', ok(housekeepingOk));
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: "Proposed, not on the web today. Housekeeping: couldn't load. Tap to try again." }));

    await waitFor(() => expect(cached(app).proposed.items[0]).toMatchObject({ id: 'housekeeping', state: 'ok', value: 61, progress: 0.61 }));
    expect(server.requests('GET /home/cards/:id').map((entry) => entry.path)).toEqual(['/home/cards/housekeeping']);
    expect(cached(app).proposed.items.map((card) => card.id)).toEqual(['housekeeping', 'ledger_alerts']);
  });

  it('keeps the error state and shows a toast when the second try fails too', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.get('/home/cards/:id', apiError('server_error', 'Server error', 500));
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));

    expect(await screen.findByText(errorSentence({ code: 'server_error', status: 500, message: 'Server error' }))).toBeTruthy();
    expect(ledgerCard(app)).toMatchObject({ state: 'error', value: null });
    // Still a retry button: the person may try again.
    expect(await screen.findByRole('button', { name: FAILED_LABEL })).toBeTruthy();
  });

  it('counts a card that the server still cannot work out (a 200 in state "error") as a failure', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.get('/home/cards/:id', ok({ ...ledgerOk, state: 'error', value: null, display: '–', caption: '' }));
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));

    expect(await screen.findByText(stillFailingMessage('City ledger'))).toBeTruthy();
    expect(ledgerCard(app)?.state).toBe('error');
  });

  it('works again after a failure', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.failNext(apiError('server_error', 'Server error', 500), { match: 'GET /home/cards/:id' });
    server.get('/home/cards/:id', ok(ledgerOk));
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));
    await screen.findByText(errorSentence({ code: 'server_error', status: 500, message: 'Server error' }));
    await fireEvent.press(await screen.findByRole('button', { name: FAILED_LABEL }));

    await waitFor(() => expect(ledgerCard(app)?.state).toBe('ok'));
  });

  it('turns a retry the app was closed in the middle of back into an error card', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.get('/home/cards/:id', ok(ledgerOk));
    await screen.findByText('14 exit passes waiting');
    // What a saved summary looks like after the app was killed while the City ledger card was being asked for again.
    const saved = clone(cached(app));
    Object.assign(saved.cards.items[2], { state: 'loading', route: null });
    const age = app.client.getQueryState(homeSummaryKey())?.dataUpdatedAt;
    app.client.setQueryData(homeSummaryKey(), { data: saved, meta: {} }, { updatedAt: age });

    settleInterruptedRetries(app.client);

    expect(ledgerCard(app)).toMatchObject({ state: 'error', value: null });
    expect(app.client.getQueryState(homeSummaryKey())?.dataUpdatedAt).toBe(age);
    // The rest is untouched, and the card can be retried again.
    expect(cached(app).cards.items.map((card) => card.state)).toEqual(['ok', 'ok', 'error', 'ok']);
    await fireEvent.press(await screen.findByRole('button', { name: FAILED_LABEL }));
    await waitFor(() => expect(ledgerCard(app)).toMatchObject({ state: 'ok', route: '/m/city_ledger' }));
  });

  it('leaves a card alone while its retry is on its way', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/home/cards/:id', async () => {
      await held;
      return ok(ledgerOk);
    });
    await screen.findByText('14 exit passes waiting');
    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));
    await screen.findByLabelText('City ledger: loading.');

    settleInterruptedRetries(app.client);
    expect(ledgerCard(app)?.state).toBe('loading');

    release();
    await waitFor(() => expect(ledgerCard(app)?.state).toBe('ok'));
  });

  it('does not ask while the phone is offline', async () => {
    const { app, server } = await openHomeTab({ answer: withFailedCards() });
    server.get('/home/cards/:id', ok(ledgerOk));
    await screen.findByText('14 exit passes waiting');
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: FAILED_LABEL }));

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests('GET /home/cards/:id')).toHaveLength(0);
    expect(ledgerCard(app)?.state).toBe('error');
  });
});
