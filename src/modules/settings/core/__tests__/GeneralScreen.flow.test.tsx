/**
 * General (SET-02): Departments and My password, nothing else. Departments opens the Departments module by route; My password
 * opens whatever screen a module maps the website's password page to, and is not drawn when none does. No Designations row.
 */
import { fireEvent, screen, within } from '@testing-library/react-native';

import settingsManifest from '../../module';
import { GeneralScreen } from '../screens/GeneralScreen';
import { BASE } from '../testing/fakeSettings';
import { renderSettingsScreen } from '../testing/render';

describe('General', () => {
  it('has Departments and My password, and no Designations row', async () => {
    await renderSettingsScreen(<GeneralScreen />);

    expect(await screen.findByText('Departments')).toBeTruthy();
    expect(screen.getByText('My password')).toBeTruthy();
    expect(screen.queryByText(/designation/i)).toBeNull();
    // Exactly two rows in the list.
    expect(within(screen.getByTestId('general-list')).getAllByRole('button')).toHaveLength(2);
  });

  it('shows how many departments there are, from the summary', async () => {
    await renderSettingsScreen(<GeneralScreen />);
    expect(await screen.findByText('14 departments')).toBeTruthy();
  });

  it('opens the Departments screen by its route', async () => {
    const app = await renderSettingsScreen(<GeneralScreen />);

    await fireEvent.press(await screen.findByTestId('general-departments'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/department');
  });

  it('opens the route the password page is mapped to (resolveWebUrl of /change/password)', async () => {
    const app = await renderSettingsScreen(<GeneralScreen />);

    await fireEvent.press(await screen.findByTestId('general-password'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/profile/password');
  });

  it('does not draw My password when no installed module maps the password page', async () => {
    await renderSettingsScreen(<GeneralScreen />, { manifests: [settingsManifest] });

    expect(await screen.findByText('Departments')).toBeTruthy();
    expect(screen.queryByText('My password')).toBeNull();
    expect(screen.queryByTestId('general-password')).toBeNull();
  });

  it('says changes need a connection while offline, and the rows still open', async () => {
    const app = await renderSettingsScreen(<GeneralScreen />);
    await screen.findByText('Departments');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('general-departments'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/department');
  });

  it('shows nothing and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<GeneralScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByText('Departments')).toBeNull();
    expect(app.server.requests(`GET ${BASE}`)).toHaveLength(0);
  });
});
