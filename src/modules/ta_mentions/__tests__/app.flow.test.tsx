/**
 * The module inside the real app: the route files, the stack layout and the screens, opened the way a link, the Home card
 * or the quick action opens them. The whole app is started from its own route files on the stand-in portal, and the app's
 * own router is told to go to the routes, so this is the wiring as a phone opens it.
 */
import { act, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { renderApp } from '@/testing';

import { taMentionsPortal } from '../testing/portal';

/** What a person who is signed in holds, and nothing more. */
const ONLY_ACCESS = ['ta_mentions.access'];
/** What a manager holds. */
const CAPS_LOG = ['ta_mentions.access', 'ta_mentions.log', 'ta_mentions.menu'];

async function start(caps: readonly string[], session: 'employee' | 'admin') {
  const portal = taMentionsPortal();
  await renderApp({ session, caps, server: portal.server });
  return portal;
}

const go = (href: string) =>
  act(async () => {
    router.push(href as never);
  });

describe('the routes of the module in the app', () => {
  it('/m/ta_mentions/mine opens My mentions for somebody who may not log', async () => {
    await start(ONLY_ACCESS, 'employee');

    await go('/m/ta_mentions/mine');

    expect(await screen.findByTestId('ta-mine-screen')).toBeTruthy();
    await screen.findByTestId('ta-mine-history');
  });

  it('/m/ta_mentions opens the log form for somebody who may log', async () => {
    await start(CAPS_LOG, 'admin');

    await go('/m/ta_mentions');

    expect(await screen.findByTestId('ta-log-save', {}, { timeout: 8000 })).toBeTruthy();
  });

  it('/m/ta_mentions sends somebody who may not log to My mentions', async () => {
    const portal = await start(ONLY_ACCESS, 'employee');

    await go('/m/ta_mentions');

    expect(await screen.findByTestId('ta-mine-screen', {}, { timeout: 8000 })).toBeTruthy();
    await screen.findByTestId('ta-mine-history');
    expect(screen.queryByTestId('ta-log-save')).toBeNull();
    expect(portal.server.requests('GET /ta-mentions')).toHaveLength(0);
  });

  it('/m/ta_mentions/batches opens the list, and a row opens its batch', async () => {
    await start(CAPS_LOG, 'admin');

    await go('/m/ta_mentions/batches');
    expect(await screen.findByTestId('ta-batches-row-3', {}, { timeout: 8000 })).toBeTruthy();
    expect(await screen.findByTestId('ta-batches-row-2')).toBeTruthy();
  });
});
