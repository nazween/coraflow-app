/**
 * Small helpers for the screen tests of the transport module: keeping the native calls quiet and pressing what is on screen.
 * Tests only.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

/** A test renderer has no native views: give any view a handle, and keep the screen reader's announcements out of the log. */
export function quietNativeBits(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
}

/** Presses the control with this test id, once it is on screen. */
export async function press(testID: string): Promise<void> {
  await fireEvent.press(await screen.findByTestId(testID));
}

/** Presses the button a screen reader knows by this name, once it is on screen. It also answers a confirm() or an action sheet. */
export async function pressNamed(name: string | RegExp): Promise<void> {
  await fireEvent.press(await screen.findByRole('button', { name }));
}

/** Picks one chip of a choice group (a radio button by its name): a department, a reason. */
export async function pick(name: string): Promise<void> {
  await fireEvent.press(await screen.findByRole('radio', { name }));
}

/** Types into the input with this test id. */
export async function type(testID: string, text: string): Promise<void> {
  await fireEvent.changeText(screen.getByTestId(testID), text);
}

/** Opens a date field (a sheet with a month grid), picks a day and presses Done. The sheet is gone when this resolves. */
export async function pickDay(boxTestId: string, ymd: string): Promise<void> {
  await fireEvent.press(await screen.findByTestId(boxTestId));
  await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
}

/** Opens a time field, types the time in the two boxes ("Type it") and presses Done. The sheet is gone when this resolves. */
export async function typeTime(boxTestId: string, hh: string, mm: string): Promise<void> {
  await fireEvent.press(await screen.findByTestId(boxTestId));
  await pressNamed('Type it');
  await fireEvent.changeText(screen.getByLabelText('Hour'), hh);
  await fireEvent.changeText(screen.getByLabelText('Minute'), mm);
  await pressNamed('Done');
  await waitFor(() => expect(screen.queryByTestId('time-field-sheet')).toBeNull());
}
