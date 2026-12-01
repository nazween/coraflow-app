/**
 * What a person does on the event form, as functions for the tests: type into a field, pick a day in the date-and-time picker, and
 * choose a person in the picker that the team builder opens. Tests only.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

/** Types into the field with this test id. */
export const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);

/** Opens a date-and-time field, taps a day of the month it shows and presses Done. The time is the picker's own. */
export async function pickDay(boxTestId: string, ymd: string) {
  await fireEvent.press(screen.getByTestId(boxTestId));
  await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('datetime-field-sheet')).toBeNull());
}

/** Turns on "Teams" and waits for the builder. */
export async function chooseTeams() {
  await fireEvent.press(screen.getByRole('radio', { name: 'Teams' }));
  await screen.findByTestId('event-team-builder');
}

/** Opens the picker of a team's leader, chooses the person with this staff ID, and waits for the picker to close. */
export async function pickLeader(team: number, staffId: string) {
  await fireEvent.press(screen.getByTestId(`event-team-${team}-leader-row`));
  await fireEvent.press(await screen.findByTestId(`event-leader-picker-row-${staffId}`));
  await waitFor(() => expect(screen.queryByTestId('event-leader-picker')).toBeNull());
}

/** Opens the picker of a team's members, ticks these people, presses Done and waits for the picker to close. */
export async function pickMembers(team: number, staffIds: string[]) {
  await fireEvent.press(screen.getByTestId(`event-team-${team}-members-row`));
  for (const staffId of staffIds) await fireEvent.press(await screen.findByTestId(`event-members-picker-row-${staffId}`));
  await fireEvent.press(screen.getByTestId('event-members-picker-done'));
  await waitFor(() => expect(screen.queryByTestId('event-members-picker')).toBeNull());
}
