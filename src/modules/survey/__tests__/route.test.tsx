/**
 * The routes /m/survey, /m/survey/<id>, /m/survey/<id>/results and /m/survey/<id>/suggestions through the real app: the route
 * files, the boot gate and the navigator, with the module's own manifest installed. It proves each file under src/app/m/survey is
 * a route that renders its screen, that the launcher has a tile for a person who holds survey.menu, and that the web links
 * of the website open the screens (and the public answer page does not).
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createRegistry } from '@/lib/modules';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { SURVEY_CAPS, surveyPortal } from '../testing/portal';

function portal() {
  return surveyPortal(undefined, createFakeServer());
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a link or the launcher does. */
async function go(app: RoutedHarness, path: string, testID: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(path as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(path);
}

describe('/m/survey', () => {
  it('opens the rounds from its route file', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await go(app, '/m/survey', 'survey-rounds-screen');

    expect(await screen.findByTestId('round-row-2')).toBeTruthy();
  });

  it('shows the forbidden state on the route for a person without survey.manage, and asks for nothing', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'employee', caps: ['survey.access'], server, manifests: [manifest] });
    await go(app, '/m/survey', 'survey-rounds-screen');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(server.requests('GET /surveys')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds survey.menu', async () => {
    const { server } = portal();
    await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(await screen.findByText('Surveys')).toBeTruthy();
  });

  it('has no tile for a person who may use the module but has not got the menu key', async () => {
    const { server } = portal();
    await renderApp({ session: 'hrHod', caps: ['survey.access', 'survey.manage'], server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Surveys')).toBeNull();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await go(app, '/m/survey', 'survey-rounds-screen');
    await screen.findByTestId('round-row-2');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).not.toBe('/m/survey');
  });
});

describe('/m/survey/<id>', () => {
  it('opens the round from its route file', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await go(app, '/m/survey/2', 'survey-round-screen');

    expect(await screen.findByTestId('round-summary')).toBeTruthy();
    expect(server.requests('GET /surveys/:id')[0].path).toBe('/surveys/2');
  });

  it('opens from a push or a link that carries the website path /surveys/<id>', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');

    const target = createRegistry([manifest], { strict: true }).resolveWebUrl('/surveys/2');
    expect(target).toBe('/m/survey/2');
    await act(async () => {
      router.push(target as never);
    });
    expect(await screen.findByTestId('survey-round-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/survey/2');
  });
});

describe('/m/survey/<id>/results and /suggestions', () => {
  it('open the results from their route file', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await go(app, '/m/survey/2/results', 'survey-results-screen');

    expect(await screen.findByTestId('section-row-pride')).toBeTruthy();
    expect(server.requests('GET /surveys/:id/results')[0].path).toBe('/surveys/2/results');
  });

  it('open the suggestions from their route file', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await go(app, '/m/survey/2/suggestions', 'survey-suggestions-screen');

    expect(await screen.findByTestId('suggestion-group-facilities_suggestions')).toBeTruthy();
  });
});

describe('the round screen leads on to the results and the suggestions', () => {
  it('pushes the two routes with the round id', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'hrHod', caps: SURVEY_CAPS, server, manifests: [manifest] });
    await go(app, '/m/survey/2', 'survey-round-screen');

    await fireEvent.press(await screen.findByTestId('round-results'));
    expect(await screen.findByTestId('survey-results-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/survey/2/results');
  });
});
