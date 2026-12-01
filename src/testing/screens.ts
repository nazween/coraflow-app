/**
 * Small helpers for flow tests that drive the real screens of the app.
 *
 *   signInWithScreen('employee')              types the staff id and the fixture password into the sign-in screen and presses Sign in
 *   signInWithScreen(' test0004 ', 'secret')  any other text is typed as it is (a lower-case or padded id, a wrong password)
 *
 * It does not wait for what follows: `await screen.findByTestId('tabs-layout')` (or whatever you expect) does.
 */
import { fireEvent, screen } from '@testing-library/react-native';

import { FIXTURE_PASSWORD, ROLE_NAMES, staffIdOf, type RoleName } from './fixtures';

export async function signInWithScreen(who: RoleName | string, password: string = FIXTURE_PASSWORD): Promise<void> {
  const staffId = (ROLE_NAMES as readonly string[]).includes(who) ? staffIdOf(who as RoleName) : who;
  // The sign-in page takes the whole ID in its number field: `TEST0004` switches it to Other ID, `ccm9001` to CCM.
  await fireEvent.changeText(await screen.findByLabelText(/^Employee (number|ID)$/), staffId);
  await fireEvent.changeText(screen.getByLabelText('Password'), password);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in with password' }));
}
