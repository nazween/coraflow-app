/**
 * Calendar (SET-20) through the harness: five switches that save as they are flipped and always send all five values,
 * success and failure of a flip, two quick flips, "Reset to defaults" with its question, and the states of a screen.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { apiError } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { CALENDAR_KEYS } from '../schemas';
import { CalendarScreen } from '../screens/CalendarScreen';
import { BASE } from '../testing/fakeSettings';
import { renderSettingsScreen } from '../testing/render';

const PUT = `PUT ${BASE}/calendar`;
const RESET = `POST ${BASE}/calendar/reset`;

beforeEach(() => {
  setHapticsEnabled(true);
});

const toggle = (name: string) => screen.getByRole('switch', { name });
const checked = (name: string) => toggle(name).props.accessibilityState.checked;

describe('the five switches', () => {
  it('show what the server holds', async () => {
    await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });

    expect(screen.getAllByRole('switch')).toHaveLength(5);
    for (const [title, on] of [
      ['Holidays', true],
      ['Birthdays', true],
      ['Trips', false],
      ['Events', true],
      ['Activities', true],
    ] as const) {
      expect(checked(title)).toBe(on);
    }
  });

  it('save as they are flipped and send all five values, with an idempotency key, then show "Saved"', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });

    await fireEvent.press(toggle('Trips'));

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    const [sent] = app.server.requests(PUT);
    expect(Object.keys(sent.body as object).sort()).toEqual([...CALENDAR_KEYS].sort());
    expect(sent.body).toEqual({ show_holidays: true, show_birthdays: true, show_trips: true, show_events: true, show_activities: true });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);

    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(app.fake.state.calendar.show_trips).toBe(true);
    expect(checked('Trips')).toBe(true);
  });

  it('every flip sends every value, whichever switch it was', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });

    await fireEvent.press(toggle('Holidays'));
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    await screen.findByText('Saved');
    await fireEvent.press(toggle('Activities'));
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(2));

    const [first, second] = app.server.requests(PUT);
    expect(first.body).toMatchObject({ show_holidays: false, show_activities: true });
    // The second body keeps the first change.
    expect(second.body).toEqual({ show_holidays: false, show_birthdays: true, show_trips: false, show_events: true, show_activities: false });
    for (const sent of [first, second]) expect(Object.keys(sent.body as object)).toHaveLength(5);
  });

  it('two quick flips are sent one after the other and both stay', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });

    await fireEvent.press(toggle('Holidays'));
    await fireEvent.press(toggle('Events'));
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(2), { timeout: 5000 });

    const [first, second] = app.server.requests(PUT);
    expect(first.body).toMatchObject({ show_holidays: false, show_events: true });
    expect(second.body).toMatchObject({ show_holidays: false, show_events: false });
    expect(app.fake.state.calendar).toMatchObject({ show_holidays: false, show_events: false });
    await waitFor(() => expect(checked('Holidays')).toBe(false));
    expect(checked('Events')).toBe(false);
  });

  it('springs back with an error haptic and the toast when a save fails, and the next flip still works', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: PUT, times: 1 });

    await fireEvent.press(toggle('Birthdays'));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(checked('Birthdays')).toBe(true));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(app.fake.state.calendar.show_birthdays).toBe(true);
    // The request that failed still carried all five values.
    expect(Object.keys(app.server.requests(PUT)[0].body as object)).toHaveLength(5);

    await fireEvent.press(toggle('Events'));
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)[1].body).toMatchObject({ show_birthdays: true, show_events: false });
  });

  it('tells the top list how many items show now', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });
    const overview = { ...app.fake.overview(), calendar: { shown: 4, total: 5 } };
    app.client.setQueryData(['settings', 'overview'], { data: overview, meta: {} });

    await fireEvent.press(toggle('Trips'));
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    await waitFor(() => {
      const cached = app.client.getQueryData<{ data: { calendar: { shown: number } } }>(['settings', 'overview']);
      expect(cached?.data.calendar.shown).toBe(5);
    }, { timeout: 4000 });
  });
});

describe('Reset to defaults', () => {
  it('asks first, and sends nothing when the answer is Cancel', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });

    await fireEvent.press(screen.getByTestId('calendar-reset'));
    expect(await screen.findByText('Reset the calendar?')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Reset the calendar?')).toBeNull());
    expect(app.server.requests(RESET)).toHaveLength(0);
    expect(checked('Trips')).toBe(false);
  });

  it('switches all five on after the question, and says so', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });

    await fireEvent.press(screen.getByTestId('calendar-reset'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Reset' }));

    await waitFor(() => expect(app.server.applied(RESET)).toHaveLength(1));
    expect(app.server.requests(RESET)[0].idempotencyKey).toBeTruthy();
    await waitFor(() => expect(checked('Trips')).toBe(true));
    for (const key of CALENDAR_KEYS) expect(app.fake.state.calendar[key]).toBe(true);
    expect(await screen.findByText('Calendar reset to defaults')).toBeTruthy();
  });

  it('shows the toast and keeps the values when the reset fails', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: RESET, times: 1 });

    await fireEvent.press(screen.getByTestId('calendar-reset'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Reset' }));

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(checked('Trips')).toBe(false);
  });
});

describe('the states of a screen', () => {
  it('greys every control and says so while the phone is offline, with the values still readable', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />);
    await screen.findByRole('switch', { name: 'Holidays' });
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    for (const node of screen.getAllByRole('switch')) expect(node.props.accessibilityState).toMatchObject({ disabled: true });
    expect(checked('Trips')).toBe(false);
    await fireEvent.press(toggle('Trips'));
    await fireEvent.press(screen.getByTestId('calendar-reset'));
    expect(app.server.requests(PUT)).toHaveLength(0);
    expect(app.server.requests(RESET)).toHaveLength(0);
  });

  it('shows no switch and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(app.server.requests(`GET ${BASE}/calendar`)).toHaveLength(0);
  });

  it('says the settings could not load, with Try again, when the read fails', async () => {
    const app = await renderSettingsScreen(<CalendarScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: `GET ${BASE}/calendar`, times: 1 }),
    });

    expect(await screen.findByText("Couldn't load the calendar settings")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'Holidays' })).toBeTruthy();
    expect(app.server.requests(`GET ${BASE}/calendar`).length).toBeGreaterThan(1);
  });
});
