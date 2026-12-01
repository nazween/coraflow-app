/**
 * Security (SET-21) through the harness: nine settings in one form with "Save" in the bar, the website's ranges enforced before
 * anything is sent, a 422 put under the field it names, one request for a double tap, a form that follows the server without
 * wiping what is being typed, and the states of a screen.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { apiError, validationFailed } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { SecurityScreen } from '../screens/SecurityScreen';
import { BASE } from '../testing/fakeSettings';
import { renderSettingsScreen } from '../testing/render';

const GET = `GET ${BASE}/security`;
const PUT = `PUT ${BASE}/security`;

/** A promise a test settles by hand, so a save can be held while the screen is looked at. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  setHapticsEnabled(true);
});

const input = (label: string) => screen.getByLabelText(label);
const type = async (label: string, text: string) => fireEvent.changeText(input(label), text);
const save = () => screen.getByRole('button', { name: /^Sav(e|ing…)$/ });
const saveDisabled = () => Boolean(save().props.accessibilityState?.disabled);

async function open(options: Parameters<typeof renderSettingsScreen>[1] = {}) {
  const app = await renderSettingsScreen(<SecurityScreen />, options);
  await screen.findByLabelText('Session timeout');
  return app;
}

describe('the form', () => {
  it('shows the nine settings as the server holds them', async () => {
    await open();

    expect(input('Session timeout').props.value).toBe('120');
    expect(input('Job applications per hour').props.value).toBe('20');
    expect(input('Profile photo size').props.value).toBe('5120');
    expect(input('CV upload size').props.value).toBe('5120');
    expect(input('Settings cache time').props.value).toBe('300');
    // Small ranges are steppers: their value is on screen as a number.
    expect(screen.getByTestId('field-otp_expiry_minutes-stepper')).toBeTruthy();
    expect(screen.getByTestId('field-otp_max_attempts-stepper')).toBeTruthy();
    expect(screen.getByTestId('field-exitpass_lead_hours-stepper')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Require a lead time' }).props.accessibilityState.checked).toBe(false);
    // The range is said under every field.
    expect(screen.getByText('People are signed out after this long without using the app. 5 to 1440 minutes.')).toBeTruthy();
    expect(screen.getByText('Largest profile photo, now 5.0 MB. 512 to 20480 KB.')).toBeTruthy();
  });

  it('keeps Save grey until something changes', async () => {
    await open();
    expect(saveDisabled()).toBe(true);

    await type('Session timeout', '180');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await type('Session timeout', '120');
    await waitFor(() => expect(saveDisabled()).toBe(true));
  });
});

describe('saving', () => {
  it('sends all nine values as numbers and a boolean, with an idempotency key, and says it is saved', async () => {
    const app = await open();
    await type('Session timeout', '180');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    const [sent] = app.server.requests(PUT);
    expect(sent.body).toEqual({
      session_timeout: 180,
      otp_expiry_minutes: 5,
      otp_max_attempts: 3,
      max_job_applications_hour: 20,
      profile_photo_max_kb: 5120,
      cv_upload_max_kb: 5120,
      cache_ttl_seconds: 300,
      exitpass_lead_time_enabled: false,
      exitpass_lead_hours: 12,
    });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(await screen.findByText('Security settings saved')).toBeTruthy();
    expect(app.fake.state.security.session_timeout).toBe(180);
    // The form shows what was saved, and is quiet again.
    expect(input('Session timeout').props.value).toBe('180');
    await waitFor(() => expect(saveDisabled()).toBe(true));
  });

  it('locks every field while the save is out, so nothing typed then is lost', async () => {
    const app = await open();
    await type('Session timeout', '90');
    await waitFor(() => expect(saveDisabled()).toBe(false));
    const hold = deferred();
    app.fake.gate = hold.promise;

    await fireEvent.press(save());

    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: true }));
    expect(input('Session timeout').props.editable).toBe(false);
    expect(input('Settings cache time').props.editable).toBe(false);
    expect(screen.getByRole('switch', { name: 'Require a lead time' }).props.accessibilityState).toMatchObject({ disabled: true });

    await act(async () => {
      hold.resolve();
    });
    expect(await screen.findByText('Security settings saved')).toBeTruthy();
    expect(app.fake.state.security.session_timeout).toBe(90);
    await waitFor(() => expect(input('Session timeout').props.editable).toBe(true));
  });

  it('sends a stepper change and the lead-time switch with the one Save, and nothing before it', async () => {
    const app = await open();

    await fireEvent.press(screen.getByRole('button', { name: 'One more One-time code expiry' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'Require a lead time' }));
    // A form: no request has gone out yet.
    expect(app.server.requests(PUT)).toHaveLength(0);
    expect(screen.getByRole('switch', { name: 'Require a lead time' }).props.accessibilityState.checked).toBe(true);

    await waitFor(() => expect(saveDisabled()).toBe(false));
    await fireEvent.press(save());
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    expect(app.server.requests(PUT)[0].body).toMatchObject({ otp_expiry_minutes: 6, exitpass_lead_time_enabled: true, exitpass_lead_hours: 12 });
  });

  it('sends one request for a double tap on Save', async () => {
    const app = await open();
    await type('Session timeout', '200');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());
    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)).toHaveLength(1);
  });
});

describe('the ranges', () => {
  it.each([
    ['Session timeout', '4', 'Enter a whole number from 5 to 1440.'],
    ['Session timeout', '1441', 'Enter a whole number from 5 to 1440.'],
    ['Session timeout', '', 'Enter a whole number from 5 to 1440.'],
    ['Session timeout', '12.5', 'Enter a whole number from 5 to 1440.'],
    ['Job applications per hour', '101', 'Enter a whole number from 1 to 100.'],
    ['Profile photo size', '511', 'Enter a whole number from 512 to 20480.'],
    ['CV upload size', '20481', 'Enter a whole number from 512 to 20480.'],
    ['Settings cache time', '29', 'Enter a whole number from 30 to 3600.'],
  ])('%s = "%s" is refused with a message, and nothing is sent', async (label, text, message) => {
    const app = await open();
    await type(label, text);
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText(message)).toBeTruthy();
    expect(app.server.requests(PUT)).toHaveLength(0);
  });

  it('accepts the least and the most of a range', async () => {
    const app = await open();
    await type('Session timeout', '5');
    await type('Settings cache time', '3600');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)[0].body).toMatchObject({ session_timeout: 5, cache_ttl_seconds: 3600 });
  });

  it('keeps a stepper inside its range: the least has no "one less"', async () => {
    await open();
    const less = screen.getByRole('button', { name: 'One less One-time code expiry' });
    for (let i = 0; i < 6; i += 1) await fireEvent.press(less);

    expect(screen.getAllByTestId('stepper-value').map((node) => node.props.children)).toContain(1);
    expect(less.props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('what the server says', () => {
  it('puts a 422 under the field it names, with no toast, and keeps what was typed', async () => {
    const app = await open();
    app.server.failNext(validationFailed({ session_timeout: ['The session timeout is not allowed.'] }), { match: PUT, times: 1 });
    await type('Session timeout', '200');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText('The session timeout is not allowed.')).toBeTruthy();
    expect(input('Session timeout').props.value).toBe('200');
    expect(screen.queryByText('Security settings saved')).toBeNull();
    expect(app.fake.state.security.session_timeout).toBe(120);
  });

  it('shows a toast and an error haptic when the save fails for another reason, and Save works again', async () => {
    const app = await open();
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: PUT, times: 1 });
    await type('Session timeout', '200');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
  });

  it('follows a change made elsewhere without wiping what is being typed', async () => {
    const app = await open();
    await type('Session timeout', '200');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    // Another phone saves a different limit; a settings notice refreshes the query.
    app.fake.state.security.cache_ttl_seconds = 600;
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['settings', 'security'] });
    });

    await waitFor(() => expect(input('Settings cache time').props.value).toBe('600'));
    expect(input('Session timeout').props.value).toBe('200');
  });

  it('tells the top list the new session numbers', async () => {
    const app = await open();
    app.client.setQueryData(['settings', 'overview'], { data: app.fake.overview(), meta: {} });
    await type('Session timeout', '200');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    await waitFor(() => {
      const cached = app.client.getQueryData<{ data: { security: { session_timeout: number } } }>(['settings', 'overview']);
      expect(cached?.data.security.session_timeout).toBe(200);
    }, { timeout: 4000 });
  });
});

describe('the states of a screen', () => {
  it('greys every control and Save while the phone is offline, with the values still readable', async () => {
    const app = await open();
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(input('Session timeout').props.editable).toBe(false);
    expect(input('Session timeout').props.value).toBe('120');
    expect(screen.getByRole('switch', { name: 'Require a lead time' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(saveDisabled()).toBe(true);
  });

  it('shows no field and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<SecurityScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByLabelText('Session timeout')).toBeNull();
    expect(app.server.requests(GET)).toHaveLength(0);
  });

  it('says the settings could not load, with Try again', async () => {
    const app = await renderSettingsScreen(<SecurityScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: GET, times: 1 }),
    });

    expect(await screen.findByText("Couldn't load the security settings")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Session timeout')).toBeTruthy();
    expect(app.server.requests(GET).length).toBeGreaterThan(1);
  });
});
