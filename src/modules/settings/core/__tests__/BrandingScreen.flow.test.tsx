/**
 * Branding (SET-23) through the harness: ten settings in one form with "Save" in the bar, the website's ranges enforced
 * before anything is sent, the Executive Office recipients required (the app never writes a name of its own), no Google Reviews
 * token and no logo, a 422 put under the field it names, and the states of a screen.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { apiError, validationFailed } from '@/testing';

import { BrandingScreen } from '../screens/BrandingScreen';
import { BASE } from '../testing/fakeSettings';
import { renderSettingsScreen } from '../testing/render';

const GET = `GET ${BASE}/branding`;
const PUT = `PUT ${BASE}/branding`;

/** A promise a test settles by hand, so a save can be held while the screen is looked at. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const input = (label: string) => screen.getByLabelText(label);
const type = async (label: string, text: string) => fireEvent.changeText(input(label), text);
const save = () => screen.getByRole('button', { name: /^Sav(e|ing…)$/ });
const saveDisabled = () => Boolean(save().props.accessibilityState?.disabled);

async function open(options: Parameters<typeof renderSettingsScreen>[1] = {}) {
  const app = await renderSettingsScreen(<BrandingScreen />, options);
  await screen.findByLabelText('Items per page');
  return app;
}

const RECIPIENTS = 'Executive Office recipients';

describe('the form', () => {
  it('shows the ten settings as the server holds them, and no logo or token', async () => {
    await open();

    expect(input('Items per page').props.value).toBe('15');
    expect(input('Calendar items per page').props.value).toBe('30');
    expect(input('Activity title length').props.value).toBe('120');
    expect(input('Buggy request notes length').props.value).toBe('2000');
    expect(input('YouTube link length').props.value).toBe('500');
    expect(input('Service charge months').props.value).toBe('12');
    expect(input('City ledger credit limit').props.value).toBe('500');
    expect(input('City ledger transactions shown').props.value).toBe('50');
    expect(input(RECIPIENTS).props.value).toBe('Test One, Test Two');
    expect(screen.getByRole('switch', { name: 'WhatsApp poll buttons' }).props.accessibilityState.checked).toBe(true);

    expect(screen.queryByText(/logo/i)).toBeNull();
    expect(screen.queryByText(/token/i)).toBeNull();
  });

  it('keeps Save grey until something changes', async () => {
    await open();
    expect(saveDisabled()).toBe(true);

    await type('Items per page', '20');
    await waitFor(() => expect(saveDisabled()).toBe(false));
  });
});

describe('saving', () => {
  it('sends all ten values, numbers as numbers, and nothing about a token, then says it is saved', async () => {
    const app = await open();
    await type('Items per page', '20');
    await type(RECIPIENTS, '  Test Three  ');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    const [sent] = app.server.requests(PUT);
    expect(sent.body).toEqual({
      default_pagination: 20,
      service_charge_months: 12,
      city_ledger_credit_limit: 500,
      city_ledger_tx_limit: 50,
      buggy_notes_max_length: 2000,
      calendar_items_per_page: 30,
      activity_title_max_length: 120,
      feed_youtube_url_max: 500,
      exitpass_whatsapp_poll: true,
      exitpass_exec_recipients: 'Test Three',
    });
    expect(Object.keys(sent.body as object)).not.toContain('google_reviews_token');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Branding saved')).toBeTruthy();
    expect(app.fake.state.branding.default_pagination).toBe(20);
    await waitFor(() => expect(saveDisabled()).toBe(true));
  });

  it('locks every field while the save is out, so nothing typed then is lost', async () => {
    const app = await open();
    await type('Items per page', '25');
    await waitFor(() => expect(saveDisabled()).toBe(false));
    const hold = deferred();
    app.fake.gate = hold.promise;

    await fireEvent.press(save());

    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: true }));
    expect(input('Items per page').props.editable).toBe(false);
    expect(input(RECIPIENTS).props.editable).toBe(false);
    expect(screen.getByRole('switch', { name: 'WhatsApp poll buttons' }).props.accessibilityState).toMatchObject({ disabled: true });

    await act(async () => {
      hold.resolve();
    });
    expect(await screen.findByText('Branding saved')).toBeTruthy();
    expect(app.fake.state.branding.default_pagination).toBe(25);
    await waitFor(() => expect(input('Items per page').props.editable).toBe(true));
  });

  it('sends the poll switch with the one Save and nothing before it', async () => {
    const app = await open();

    await fireEvent.press(screen.getByRole('switch', { name: 'WhatsApp poll buttons' }));
    expect(app.server.requests(PUT)).toHaveLength(0);
    await waitFor(() => expect(saveDisabled()).toBe(false));
    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)[0].body).toMatchObject({ exitpass_whatsapp_poll: false });
  });

  it('tells the top list the new page size and ledger limit', async () => {
    const app = await open();
    app.client.setQueryData(['settings', 'overview'], { data: app.fake.overview(), meta: {} });
    await type('City ledger credit limit', '750');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());
    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));

    await waitFor(() => {
      const cached = app.client.getQueryData<{ data: { branding: { city_ledger_credit_limit: number } } }>(['settings', 'overview']);
      expect(cached?.data.branding.city_ledger_credit_limit).toBe(750);
    }, { timeout: 4000 });
  });
});

describe('the ranges', () => {
  it.each([
    ['Items per page', '4', 'Enter a whole number from 5 to 100.'],
    ['Items per page', '101', 'Enter a whole number from 5 to 100.'],
    ['Calendar items per page', '9', 'Enter a whole number from 10 to 100.'],
    ['Activity title length', '49', 'Enter a whole number from 50 to 500.'],
    ['Buggy request notes length', '10001', 'Enter a whole number from 100 to 10000.'],
    ['YouTube link length', '99', 'Enter a whole number from 100 to 2000.'],
    ['Service charge months', '0', 'Enter a whole number from 1 to 36.'],
    ['City ledger credit limit', '50001', 'Enter a whole number from 0 to 50000.'],
    ['City ledger credit limit', '-1', 'Enter a whole number from 0 to 50000.'],
    ['City ledger transactions shown', '9', 'Enter a whole number from 10 to 500.'],
  ])('%s = "%s" is refused with a message, and nothing is sent', async (label, text, message) => {
    const app = await open();
    await type(label, text);
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText(message)).toBeTruthy();
    expect(app.server.requests(PUT)).toHaveLength(0);
  });

  it('accepts a credit limit of 0, the least the website takes', async () => {
    const app = await open();
    await type('City ledger credit limit', '0');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    await waitFor(() => expect(app.server.applied(PUT)).toHaveLength(1));
    expect(app.server.requests(PUT)[0].body).toMatchObject({ city_ledger_credit_limit: 0 });
  });

  it('requires the Executive Office recipients: the app never writes a name of its own', async () => {
    const app = await open();
    await type(RECIPIENTS, '   ');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText(/Enter at least one name/)).toBeTruthy();
    expect(app.server.requests(PUT)).toHaveLength(0);
  });
});

describe('what the server says', () => {
  it('puts a 422 under the field it names', async () => {
    const app = await open();
    app.server.failNext(validationFailed({ exitpass_exec_recipients: ['The recipients are not valid.'] }), { match: PUT, times: 1 });
    await type(RECIPIENTS, 'Test Four');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText('The recipients are not valid.')).toBeTruthy();
    expect(input(RECIPIENTS).props.value).toBe('Test Four');
    expect(screen.queryByText('Branding saved')).toBeNull();
  });

  it('shows a toast when the save fails for another reason', async () => {
    const app = await open();
    app.server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: PUT, times: 1 });
    await type('Items per page', '20');
    await waitFor(() => expect(saveDisabled()).toBe(false));

    await fireEvent.press(save());

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(app.fake.state.branding.default_pagination).toBe(15);
  });
});

describe('the states of a screen', () => {
  it('greys every control and Save while the phone is offline, with the values still readable', async () => {
    const app = await open();
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(input('Items per page').props.editable).toBe(false);
    expect(input(RECIPIENTS).props.editable).toBe(false);
    expect(input(RECIPIENTS).props.value).toBe('Test One, Test Two');
    expect(screen.getByRole('switch', { name: 'WhatsApp poll buttons' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(saveDisabled()).toBe(true);
  });

  it('shows no field and asks for nothing without settings.access', async () => {
    const app = await renderSettingsScreen(<BrandingScreen />, { caps: [] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByLabelText('Items per page')).toBeNull();
    expect(app.server.requests(GET)).toHaveLength(0);
  });

  it('says the settings could not load, with Try again', async () => {
    await renderSettingsScreen(<BrandingScreen />, {
      setup: (server) => server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: GET, times: 1 }),
    });

    expect(await screen.findByText("Couldn't load the branding settings")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Items per page')).toBeTruthy();
  });
});
