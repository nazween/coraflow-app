/**
 * Change notices through the whole shell (master plan section 7), with the real registry holding the module's own manifest:
 * a notice "survey / round / <id> / responded" refreshes only the round and the results that are on screen, and never the list
 * of rounds, the suggestions or any other round. Any other notice about the round also refreshes the list and the suggestions.
 * The portal sends at most one "responded" notice per round per ten minutes on purpose, and there is no polling here.
 */
import { act, screen, waitFor } from '@testing-library/react-native';

import { createFakeServer, fakeNotice, fakeSocket, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { RoundScreen } from '../screens/RoundScreen';
import { RoundsScreen } from '../screens/RoundsScreen';
import { ResultsScreen } from '../screens/ResultsScreen';
import { SuggestionsScreen } from '../screens/SuggestionsScreen';
import { SURVEY_CAPS, surveyPortal } from '../testing/portal';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

const SETTINGS = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };

/** Everything a person can have open at once in the stack: the list, a round, its results and its suggestions. */
function Stack() {
  return (
    <>
      <RoundsScreen />
      <RoundScreen id="2" />
      <ResultsScreen id="2" />
      <SuggestionsScreen id="2" />
    </>
  );
}

const reads = (server: FakeServer) => ({
  list: server.requests('GET /surveys').length,
  round: server.requests('GET /surveys/:id').length,
  results: server.requests('GET /surveys/:id/results').length,
  suggestions: server.requests('GET /surveys/:id/suggestions').length,
});

async function start(server: FakeServer = createFakeServer()) {
  const portal = surveyPortal(undefined, server);
  const app = await renderWithApp(<Stack />, {
    session: 'hrHod',
    caps: SURVEY_CAPS,
    server: portal.server,
    manifests: [manifest],
    settings: SETTINGS,
    noJitter: true,
  });
  await screen.findByTestId('suggestion-group-facilities_suggestions');
  await screen.findByTestId('section-row-pride');
  await screen.findByTestId('round-row-2');
  await screen.findByTestId('link-row-11');
  return { app, server: portal.server };
}

async function settle(app: ScreenHarness, ms = 80) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

describe('a notice that somebody answered', () => {
  it('refreshes the round and its results, and nothing else', async () => {
    const { app, server } = await start();
    const baseline = reads(server);
    expect(baseline).toEqual({ list: 1, round: expect.any(Number), results: 1, suggestions: 1 });
    const socket = await goLive(app);
    await settle(app);
    const before = reads(server);

    socket.emit([fakeNotice('survey', 'round', 2, 'responded', 3001)]);
    await waitFor(() => expect(reads(server).results).toBe(before.results + 1));
    await settle(app);

    const after = reads(server);
    expect(after.results).toBe(before.results + 1);
    expect(after.round).toBe(before.round + 1);
    // The list of rounds and the suggestions are not named by this notice: they are not fetched again.
    expect(after.list).toBe(before.list);
    expect(after.suggestions).toBe(before.suggestions);
  });

  it('does nothing for a round that is not on screen', async () => {
    const { app, server } = await start();
    const socket = await goLive(app);
    await settle(app);
    const before = reads(server);

    socket.emit([fakeNotice('survey', 'round', 9, 'responded', 3002)]);
    await settle(app, 150);

    expect(reads(server)).toEqual(before);
  });
});

describe('any other notice about the round (a write by another manager)', () => {
  it('also refreshes the list of rounds and the suggestions', async () => {
    const { app, server } = await start();
    const socket = await goLive(app);
    await settle(app);
    const before = reads(server);

    socket.emit([fakeNotice('survey', 'round', 2, 'updated', 3004)]);
    await waitFor(() => expect(reads(server).list).toBe(before.list + 1));
    await settle(app);

    const after = reads(server);
    expect(after.list).toBe(before.list + 1);
    expect(after.round).toBe(before.round + 1);
    expect(after.results).toBe(before.results + 1);
    expect(after.suggestions).toBe(before.suggestions + 1);
  });
});
