/**
 * The route /m/department through the real app: the route file, the boot gate and the navigator, with the module's own
 * manifest installed. It proves the file under src/app/m/department is a route that renders the screen, that the Apps tab
 * has no tile for it, and that the Back button leaves it.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createFakeServer, ok, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';

const MANAGE = ['department.access', 'department.manage'];

function server() {
  const fake = createFakeServer();
  fake.get('/hr/departments', ok([{ id: 1, name: 'Test Kitchen', staff_count: 3 }]));
  return fake;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as the Employees menu does. */
async function openScreen(app: RoutedHarness) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push('/m/department');
  });
  expect(await screen.findByTestId('departments-screen')).toBeTruthy();
  expect(app.pathname()).toBe('/m/department');
}

describe('/m/department', () => {
  it('opens the screen from its route file and lists the departments', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGE, server: server(), manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByText('Test Kitchen')).toBeTruthy();
    expect(screen.getByText('3 people')).toBeTruthy();
  });

  it('shows the forbidden state on the route for a person without department.manage', async () => {
    const fake = server();
    const app = await renderApp({ session: 'employee', caps: ['department.access'], server: fake, manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(fake.requests('GET /hr/departments')).toHaveLength(0);
  });

  it('has no tile in the Apps tab, even for a person who holds both department keys', async () => {
    await renderApp({ session: 'hrHod', caps: MANAGE, server: server(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Departments')).toBeNull();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGE, server: server(), manifests: [manifest] });
    await openScreen(app);
    await screen.findByText('Test Kitchen');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('departments-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/department');
  });
});
