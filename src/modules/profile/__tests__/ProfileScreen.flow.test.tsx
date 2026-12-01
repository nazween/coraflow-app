/**
 * The full profile through the harness (acceptance 5, 7 and 10): the hero and its photo, the contact card with its states and
 * the e-mail sheet, the verification link with its countdown, the personal details, the island rows, and the loading, error,
 * offline and forbidden states.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Share } from 'react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, meFixture, ok, renderWithApp, type FakeServer, type RoleName } from '@/testing';
import type { Me } from '@/lib/auth';

import { installProfileRoutes, type ProfilePortal } from '../components/portal.testing';
import manifest from '../module';
import { ProfileScreen } from '../screens/ProfileScreen';

// The photo picker is the foundation's; here it answers what the test says.
jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), pickImage: jest.fn() }));
// eslint-disable-next-line import/first
import { pickImage } from '@/lib/files';

const pick = pickImage as jest.Mock;

const ISLAND_MODULES = [fakeManifest('my_room'), fakeManifest('service_charge'), fakeManifest('city_ledger')];

const PICKED = { uri: 'file:///cache/ImagePicker/test-photo.jpg', name: 'test-photo.jpg', type: 'image/jpeg', size: 40_000, width: 800, height: 800 };

interface Options {
  who?: RoleName | Me;
  portal?: Partial<ProfilePortal>;
  server?: FakeServer;
  manifests?: ReturnType<typeof fakeManifest>[];
  offline?: boolean;
}

async function openProfile({ who = 'employee', portal: overrides, server = createFakeServer(), manifests = [], offline }: Options = {}) {
  const portal = installProfileRoutes(server, overrides);
  const app = await renderWithApp(<ProfileScreen />, { session: who, server, manifests: [manifest, ...manifests], offline });
  return { app, server, portal };
}

/** Plays `ms` of the clock, letting the requests it starts finish. */
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  resetNetMonitor();
  pick.mockReset();
});

describe('the hero and the contact card', () => {
  it('shows the photo, the name, the copyable staff ID and the position and department', async () => {
    await openProfile();

    expect(await screen.findByTestId('contact-card')).toBeTruthy();
    const hero = within(screen.getByTestId('profile-hero'));
    expect(hero.getByText('Test Employee')).toBeTruthy();
    expect(hero.getByText('TEST0004')).toBeTruthy();
    expect(hero.getByText('Test Cook · Test Kitchen')).toBeTruthy();
    expect(hero.getByRole('button', { name: 'Employee ID TEST0004. Copy.' })).toBeTruthy();
    expect(hero.getByRole('button', { name: 'Change photo' })).toBeTruthy();
  });

  it('shows the phone and the e-mail address, each with a Verified pill, and no buttons to press', async () => {
    await openProfile();
    const card = within(await screen.findByTestId('contact-card'));

    expect(card.getByText('+960 700 0101')).toBeTruthy();
    expect(card.getByText('Phone · WhatsApp messages go here')).toBeTruthy();
    expect(card.getByText('test.employee@example.test')).toBeTruthy();
    expect(card.getAllByText('Verified')).toHaveLength(2);
    expect(card.queryByText('Send verification link')).toBeNull();
    expect(card.queryByText('Verify')).toBeNull();
  });

  it('shows an unverified phone with a Verify button, and an unverified address with its link button', async () => {
    await openProfile({ portal: { verification: { email_verified: false, phone_verified: false, needs_verification: true } } });
    const card = within(await screen.findByTestId('contact-card'));

    expect(card.getAllByText('Unverified')).toHaveLength(2);
    expect(card.getByRole('button', { name: 'Verify' })).toBeTruthy();
    expect(card.getByRole('button', { name: 'Send verification link' })).toBeTruthy();
  });

  it('shows "Add a phone number" and "Add your email address" when the record has neither', async () => {
    await openProfile({ portal: { user: { phone_number: null, email: null } as ProfilePortal['user'] } });
    const card = within(await screen.findByTestId('contact-card'));

    expect(card.getByText('Add a phone number')).toBeTruthy();
    expect(card.getByText('So approvals can reach you on WhatsApp')).toBeTruthy();
    expect(card.getByText('Add your email address')).toBeTruthy();
    expect(card.queryByText('Verified')).toBeNull();
    expect(card.queryByText('Unverified')).toBeNull();
  });

  it('copies the staff ID', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await openProfile();
    await fireEvent.press(await screen.findByRole('button', { name: 'Employee ID TEST0004. Copy.' }));

    await waitFor(() => expect(share).toHaveBeenCalledWith({ message: 'TEST0004' }));
    share.mockRestore();
  });

  it('adds a note when the sign-in was not a password one', async () => {
    await openProfile({ portal: { canChangeContact: false } });
    expect(await screen.findByText('Sign in with your password to change your email or phone.')).toBeTruthy();
  });
});

describe('personal details', () => {
  it('lists the HR facts as plain rows with the note, and leaves the Role row out for an Employee', async () => {
    await openProfile();
    const facts = within(await screen.findByTestId('facts-card'));

    expect(facts.getByLabelText('Employee ID, TEST0004')).toBeTruthy();
    expect(facts.getByLabelText('Department, Test Kitchen')).toBeTruthy();
    expect(facts.getByLabelText('Position, Test Cook')).toBeTruthy();
    expect(facts.queryByLabelText(/^Role,/)).toBeNull();
    expect(facts.getByLabelText(/^Joined, 5 Mar 2019 · \d+ years$/)).toBeTruthy();
    expect(facts.getByLabelText('Birthday, 14 March')).toBeTruthy();
    expect(screen.getByText('These come from HR records. Ask HR if something is wrong.')).toBeTruthy();
  });

  it('shows the Role row for a head of department', async () => {
    await openProfile({ who: 'hod', portal: { user: { role: 'HOD', role_label: 'Head of Department' } as ProfilePortal['user'] } });
    const facts = within(await screen.findByTestId('facts-card'));
    expect(facts.getByLabelText('Role, Head of Department')).toBeTruthy();
  });

  it('says "Not set" for a birthday and a join date the record does not have', async () => {
    await openProfile({ portal: { user: { birthday: null, join_date: null } as ProfilePortal['user'] } });
    const facts = within(await screen.findByTestId('facts-card'));
    expect(facts.getByLabelText('Birthday, Not set')).toBeTruthy();
    expect(facts.getByLabelText('Joined, Not set')).toBeTruthy();
  });
});

describe('on the island', () => {
  const ISLAND = {
    room: { room_number: '214', block: 'B' },
    service_charge: { month: '2026-10', amount: 412.5 },
    city_ledger: { amount: 22, period: { from: '2026-11-21', to: '2026-12-20' } },
  };

  it('shows a row for each installed module with a value, and opens the module', async () => {
    const { app } = await openProfile({ portal: { onIsland: ISLAND }, manifests: ISLAND_MODULES });
    const island = within(await screen.findByTestId('island-card'));

    expect(island.getByText('My room')).toBeTruthy();
    expect(island.getByText('Room 214 · Block B')).toBeTruthy();
    expect(island.getByText('Service charge')).toBeTruthy();
    expect(island.getByText('October 2026')).toBeTruthy();
    expect(island.getByText('$412.50')).toBeTruthy();
    expect(island.getByText('City ledger')).toBeTruthy();
    expect(island.getByText('21 Nov to 20 Dec')).toBeTruthy();

    await fireEvent.press(island.getByText('My room'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/my_room');
    await fireEvent.press(island.getByText('City ledger'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/city_ledger');
  });

  it('hides the row of a module that is not installed', async () => {
    await openProfile({ portal: { onIsland: ISLAND }, manifests: [fakeManifest('my_room')] });
    const island = within(await screen.findByTestId('island-card'));
    expect(island.getByText('My room')).toBeTruthy();
    expect(island.queryByText('Service charge')).toBeNull();
    expect(island.queryByText('City ledger')).toBeNull();
  });

  it('hides the whole group when no row qualifies', async () => {
    await openProfile({ portal: { onIsland: ISLAND } });
    await screen.findByTestId('contact-card');
    expect(screen.queryByTestId('island-card')).toBeNull();
    expect(screen.queryByText('On the island')).toBeNull();

    // Modules installed but nothing for this person (the parts are null): no group either.
    await openProfile({ manifests: ISLAND_MODULES });
    await waitFor(() => expect(screen.queryByTestId('island-card')).toBeNull());
  });
});

describe('Sign-in', () => {
  it('has one row to Sign-in and security that says how the person signs in', async () => {
    const me = meFixture('employee');
    me.signin = { pin: 'active', passkeys: 1, google: true, apple: false, prompt: null };
    const { app } = await openProfile({ who: me });

    await fireEvent.press(await screen.findByTestId('signin-methods-row'));
    expect(screen.getByText('Password, PIN, 1 passkey, Google')).toBeTruthy();
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/profile/security');
  });
});

describe('the states', () => {
  it('shows the hero from the cached me and the skeletons of the cards while the profile loads', async () => {
    const server = createFakeServer();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    installProfileRoutes(server);
    server.get('/me/profile', async () => {
      await gate;
      return ok({});
    });

    await renderWithApp(<ProfileScreen />, { session: 'employee', server, manifests: [manifest] });

    // Before the answer: the hero is the person from `me`, the cards are skeletons, no card has a row yet.
    expect(within(screen.getByTestId('profile-hero')).getByText('Test Employee')).toBeTruthy();
    expect(screen.getByTestId('contact-skeleton')).toBeTruthy();
    expect(screen.getByTestId('facts-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('contact-card')).toBeNull();
    release();
  });

  it('says "Couldn’t load your profile" with Try again, keeps the hero, and recovers on retry', async () => {
    const server = createFakeServer();
    installProfileRoutes(server);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /me/profile', times: 5 });
    await renderWithApp(<ProfileScreen />, { session: 'employee', server, manifests: [manifest] });

    expect(await screen.findByText('Couldn’t load your profile')).toBeTruthy();
    expect(within(screen.getByTestId('profile-hero')).getByText('Test Employee')).toBeTruthy();
    expect(screen.queryByTestId('contact-card')).toBeNull();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('contact-card')).toBeTruthy();
    expect(screen.queryByText('Couldn’t load your profile')).toBeNull();
  });

  it('says "You don\'t have access" on a 403', async () => {
    const server = createFakeServer();
    installProfileRoutes(server);
    server.get('/me/profile', forbidden());
    await renderWithApp(<ProfileScreen />, { session: 'employee', server, manifests: [manifest] });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('contact-card')).toBeNull();
  });

  it('keeps the saved profile readable offline, under a banner, with every write control dimmed', async () => {
    const { app } = await openProfile();
    await screen.findByTestId('contact-card');

    await app.setOnline(false);

    expect(await screen.findByTestId('profile-offline')).toBeTruthy();
    expect(screen.getByText(/^Offline · profile as saved at \d{2}:\d{2}$/)).toBeTruthy();
    expect(screen.getByText('+960 700 0101')).toBeTruthy();
    expect(screen.getByText('test.employee@example.test')).toBeTruthy();
    expect(screen.getByTestId('phone-row')).toBeDisabled();
    expect(screen.getByTestId('email-row')).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Off' })).toBeDisabled();

    // The photo button asks for a connection instead of opening the sheet.
    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.queryByTestId('action-sheet')).toBeNull();
  });

  it('says it is offline when there is nothing saved yet', async () => {
    await openProfile({ offline: true });
    expect(await screen.findByText('Couldn’t load your profile')).toBeTruthy();
    expect(screen.getByText('You’re offline. Connect to load your profile.')).toBeTruthy();
  });
});

describe('the photo (PROF-01)', () => {
  it('offers Take photo and Choose from library, sends the picked photo as the avatar, and reads the profile again', async () => {
    pick.mockResolvedValue(PICKED);
    const { server, portal } = await openProfile();
    await screen.findByTestId('contact-card');
    const before = server.requests('GET /me/profile').length;

    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    const sheet = within(await screen.findByTestId('action-sheet'));
    expect(sheet.getByText('Take photo')).toBeTruthy();
    expect(sheet.getByText('Choose from library')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-1'));

    await waitFor(() => expect(server.applied('POST /me/profile')).toHaveLength(1));
    // The picker is asked for 800 pixels: enough for an avatar.
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ source: 'library', maxEdge: 800 }));
    // The upload helper sends PATCH as POST with the override header, as multipart.
    const [sent] = server.requests('POST /me/profile');
    expect(sent.headers['x-http-method-override']).toBe('PATCH');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.profileWrites).toEqual([{ email: null, avatar: true }]);
    expect(await screen.findByText('Photo updated')).toBeTruthy();
    // The profile and me are read again: the new address is the server's.
    await waitFor(() => expect(server.requests('GET /me/profile').length).toBeGreaterThan(before));
    expect(portal.user.avatar_url).toBe(portal.nextAvatar);
    await waitFor(() => expect(server.requests('GET /me').length).toBeGreaterThan(1));
  });

  it('takes a photo with the camera', async () => {
    pick.mockResolvedValue(PICKED);
    const { server } = await openProfile();
    await screen.findByTestId('contact-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(server.applied('POST /me/profile')).toHaveLength(1));
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ source: 'camera' }));
  });

  it('does nothing when the picker is closed', async () => {
    pick.mockResolvedValue({ canceled: true });
    const { server } = await openProfile();
    await screen.findByTestId('contact-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-1'));

    await waitFor(() => expect(pick).toHaveBeenCalled());
    expect(server.requests('POST /me/profile')).toHaveLength(0);
  });

  it('says what to switch on when the permission was refused', async () => {
    pick.mockResolvedValue({ denied: true, permission: 'camera', canAskAgain: false });
    const { server } = await openProfile();
    await screen.findByTestId('contact-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('Allow camera access in Settings to take a photo.')).toBeTruthy();
    expect(server.requests('POST /me/profile')).toHaveLength(0);
  });

  it('shows the server\'s sentence when it refuses the photo, and the old photo stays', async () => {
    pick.mockResolvedValue(PICKED);
    const { server, portal } = await openProfile();
    await screen.findByTestId('contact-card');
    const before = portal.user.avatar_url;
    server.post(
      '/me/profile',
      apiError('validation_failed', 'Please check the form.', 422, { fields: { avatar: ['The photo must be a JPG, PNG or WebP image.'] } }),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-1'));

    expect(await screen.findByText('The photo must be a JPG, PNG or WebP image.')).toBeTruthy();
    expect(portal.user.avatar_url).toBe(before);
  });

  it('says the photo is too large on a 413', async () => {
    pick.mockResolvedValue(PICKED);
    const { server } = await openProfile();
    await screen.findByTestId('contact-card');
    server.post('/me/profile', apiError('validation_failed', 'Too large.', 413, { reason: 'too_large' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-1'));

    expect(await screen.findByText('That photo is too large. Choose a smaller one.')).toBeTruthy();
  });
});

describe('the e-mail sheet (PROF-02)', () => {
  const openSheet = async () => {
    await fireEvent.press(await screen.findByTestId('email-row'));
    return screen.findByTestId('email-form');
  };

  it('saves a new address, turns the pill to Unverified and brings the link button', async () => {
    const { server, portal } = await openProfile();
    const form = within(await openSheet());
    expect(screen.getByTestId('email-field').props.value).toBe('test.employee@example.test');

    await fireEvent.changeText(form.getByTestId('email-field'), 'new.address@example.test');
    await fireEvent.press(form.getByTestId('email-save'));

    await waitFor(() => expect(server.applied('POST /me/profile')).toHaveLength(1));
    const [sent] = server.requests('POST /me/profile');
    expect(sent.headers['x-http-method-override']).toBe('PATCH');
    expect(portal.profileWrites).toEqual([{ email: 'new.address@example.test', avatar: false }]);
    expect(portal.user.email).toBe('new.address@example.test');

    expect(await screen.findByText('Email saved. We sent a link to check it.')).toBeTruthy();
    const card = within(await screen.findByTestId('contact-card'));
    await waitFor(() => expect(card.getByText('new.address@example.test')).toBeTruthy());
    expect(card.getByText('Unverified')).toBeTruthy();
    expect(card.getByRole('button', { name: 'Send verification link' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('email-form')).toBeNull());
  });

  it('puts a refused address under the field and keeps the sheet open', async () => {
    const { portal } = await openProfile();
    const form = within(await openSheet());

    await fireEvent.changeText(form.getByTestId('email-field'), 'taken@example.test');
    await fireEvent.press(form.getByTestId('email-save'));

    expect(await screen.findByText('That email address is already in use.')).toBeTruthy();
    expect(screen.getByTestId('email-form')).toBeTruthy();
    expect(portal.user.email).toBe('test.employee@example.test');
  });

  it('does not send an address that cannot be one', async () => {
    const { server } = await openProfile();
    const form = within(await openSheet());

    await fireEvent.changeText(form.getByTestId('email-field'), 'not an address');
    await fireEvent.press(form.getByTestId('email-save'));

    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(server.requests('POST /me/profile')).toHaveLength(0);
  });

  it('says the website\'s sentence when the sign-in was not a password one', async () => {
    const { portal } = await openProfile({ portal: { canChangeContact: false } });
    const form = within(await openSheet());

    await fireEvent.changeText(form.getByTestId('email-field'), 'new.address@example.test');
    await fireEvent.press(form.getByTestId('email-save'));

    const notice = await screen.findByTestId('email-notice');
    expect(within(notice).getByText('Sign in with your password to change your email or phone.')).toBeTruthy();
    expect(portal.user.email).toBe('test.employee@example.test');
  });
});

describe('the verification link (PROF-04)', () => {
  const UNVERIFIED = { verification: { email_verified: false, phone_verified: true, needs_verification: false } };

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('counts down from 0:59 after sending, shows "Link sent", then offers "Send again"', async () => {
    const { server } = await openProfile({ portal: UNVERIFIED });
    const send = await screen.findByRole('button', { name: 'Send verification link' });

    await fireEvent.press(send);
    await waitFor(() => expect(server.applied('POST /me/email/verification')).toHaveLength(1));

    const card = within(screen.getByTestId('contact-card'));
    expect(await card.findByRole('button', { name: 'Send again in 0:59' })).toBeDisabled();
    expect(card.getByText('Link sent')).toBeTruthy();
    expect(card.queryByText('Unverified')).toBeNull();

    await advance(1000);
    expect(card.getByRole('button', { name: 'Send again in 0:58' })).toBeTruthy();
    await advance(30_000);
    expect(card.getByRole('button', { name: 'Send again in 0:28' })).toBeTruthy();

    await advance(28_000);
    expect(card.getByRole('button', { name: 'Send again' })).toBeEnabled();
    expect(card.getByText('Link sent')).toBeTruthy();
  });

  it('sends again once the countdown is over', async () => {
    const { server, portal } = await openProfile({ portal: UNVERIFIED });
    await fireEvent.press(await screen.findByRole('button', { name: 'Send verification link' }));
    await waitFor(() => expect(server.applied('POST /me/email/verification')).toHaveLength(1));
    await advance(60_000);
    portal.emailWait = 0;

    await fireEvent.press(within(screen.getByTestId('contact-card')).getByRole('button', { name: 'Send again' }));

    await waitFor(() => expect(server.applied('POST /me/email/verification')).toHaveLength(2));
    expect(await within(screen.getByTestId('contact-card')).findByRole('button', { name: 'Send again in 0:59' })).toBeTruthy();
  });

  it('shows the wait the portal asks for when a mail went out a moment ago', async () => {
    const { portal } = await openProfile({ portal: { ...UNVERIFIED, emailWait: 42 } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Send verification link' }));

    expect(await screen.findByText('A link was sent a moment ago. Check your email.')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Send again in 0:42' })).toBeDisabled();
    expect(portal.mailsSent).toBe(0);
  });

  it('is dimmed offline and says "Needs a connection"', async () => {
    const { app, server } = await openProfile({ portal: UNVERIFIED });
    await screen.findByRole('button', { name: 'Send verification link' });
    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Send verification link' })).toBeDisabled());
    expect(server.requests('POST /me/email/verification')).toHaveLength(0);
  });
});
