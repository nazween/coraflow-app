/**
 * What a person does on the task screens, as functions for the tests: pick a day in the date picker, type into a field and choose a
 * chip. Tests only.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

/** Opens a date field's picker, taps a day and presses Done. */
export async function pickDate(boxTestId: string, ymd: string) {
  await fireEvent.press(screen.getByTestId(boxTestId));
  await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
}

export const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
export const choose = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
