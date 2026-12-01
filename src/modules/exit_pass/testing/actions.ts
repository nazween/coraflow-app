/**
 * What a person does on the pass forms, as functions for the tests: pick a day in the date picker, type into a field, choose a chip
 * and press the submit button. Tests only.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

/** Opens a date field's picker, taps a day and presses Done. */
export async function pickDate(boxTestId: string, ymd: string) {
  await fireEvent.press(screen.getByTestId(boxTestId));
  await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
}

export const submit = () => fireEvent.press(screen.getByRole('button', { name: /Send for approval|Save changes/ }));
export const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
export const choose = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));

/** The days, the destination and the two choices of an ordinary request. */
export async function fillPass(options: { departure?: string; back?: string; destination?: string; transfer?: string; leave?: string } = {}) {
  await pickDate('exit-pass-departure-box', options.departure ?? '2026-11-24');
  if (options.back) await pickDate('exit-pass-return-box', options.back);
  await type('Going to', options.destination ?? 'Test Atoll');
  await choose(options.transfer ?? 'Boat');
  await choose(options.leave ?? 'Annual Leave');
}
