/**
 * "Viewing as" (acceptance 1): the control shows only with the capability home.view_as and a list of layouts from the server;
 * picking one asks GET /home?as=<profile>; while previewing a banner says the numbers are the person's own; the choice lives in
 * memory and is gone after a sign-out.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { wipeUserData } from '@/lib/storage';
import { apiError, ok } from '@/testing';
import { errorSentence } from '@/ui';

import { useViewAsStore, previewSentence, profilePhrase, profileSegment } from '../viewAs';

import { ADMIN_CAPS, admin, clone, openHomeTab, patient, resetExtras } from '../testing/helpers';

patient();

beforeEach(() => resetExtras());

/** The answer the server gives for `as=<profile>`: the same person, laid out as that profile. */
function laidOutAs(profile: string) {
  const answer = clone(admin);
  answer.profile = profile;
  answer.previewing = true;
  answer.greeting.line = profile === 'hod' ? 'Front Office' : 'Test Line';
  answer.needs_you = [];
  answer.can_approve = profile === 'hod';
  answer.cards.title = 'Your day';
  answer.quick_actions.editable = false;
  return answer;
}

const answerFor = (as: string | undefined) => (as ? laidOutAs(as) : admin);
const homeAsks = (server: { requests: (match: string) => { query: Record<string, unknown> }[] }) =>
  server.requests('GET /home').map((entry) => entry.query.as);

describe('who sees the control', () => {
  it('shows a segmented control of the four layouts with the capability and the options', async () => {
    await openHomeTab({ answer: answerFor });
    await screen.findByText('14 exit passes waiting');

    expect(screen.getByTestId('home-view-as')).toBeTruthy();
    expect(screen.getByText('Viewing as')).toBeTruthy();
    for (const label of ['Admin', 'HOD', 'Employee', 'Security']) expect(screen.getByRole('radio', { name: label === 'HOD' ? 'Head of Department' : label })).toBeTruthy();
    // The person's own layout is the chosen one, and no banner is shown.
    expect(screen.getByRole('radio', { name: 'Admin' })).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
    expect(screen.queryByTestId('home-preview-banner')).toBeNull();
  });

  it('shows nothing without the capability, whatever the server lists', async () => {
    await openHomeTab({ answer: answerFor, caps: ADMIN_CAPS.filter((cap) => cap !== 'home.view_as') });
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByTestId('home-view-as')).toBeNull();
    expect(screen.queryByText('Viewing as')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('shows nothing when the server offers no layouts to preview', async () => {
    const answer = clone(admin);
    answer.profile_options = [];
    await openHomeTab({ answer });
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByTestId('home-view-as')).toBeNull();
  });

  it('shows nothing when the only layout is the person\'s own: there is nothing to switch to', async () => {
    const answer = clone(admin);
    answer.profile_options = ['admin'];
    await openHomeTab({ answer });
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByTestId('home-view-as')).toBeNull();
  });
});

describe('previewing another layout', () => {
  it('asks GET /home?as=hod, shows the preview banner and puts the control on HOD', async () => {
    const { server } = await openHomeTab({ answer: answerFor });
    await screen.findByText('14 exit passes waiting');
    expect(homeAsks(server)).toEqual([undefined]);

    await fireEvent.press(screen.getByRole('radio', { name: 'Head of Department' }));

    // The layout of a Head of Department: its own title and no admin rows.
    expect(await screen.findByText('Your day')).toBeTruthy();
    expect(screen.getByText('Preview: Home as a Head of Department sees it. Numbers are yours.')).toBeTruthy();
    expect(screen.queryByText('14 exit passes waiting')).toBeNull();
    expect(homeAsks(server)).toEqual([undefined, 'hod']);
    expect(screen.getByRole('radio', { name: 'Head of Department' })).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
    expect(useViewAsStore.getState().profile).toBe('hod');
  });

  it('says it for each layout, in the role\'s own words', () => {
    expect(previewSentence('admin')).toBe('Preview: Home as an Admin sees it. Numbers are yours.');
    expect(previewSentence('hod')).toBe('Preview: Home as a Head of Department sees it. Numbers are yours.');
    expect(previewSentence('employee')).toBe('Preview: Home as an Employee sees it. Numbers are yours.');
    expect(previewSentence('security')).toBe('Preview: Home as a Security officer sees it. Numbers are yours.');
    // A layout the app has never heard of still reads as a sentence.
    expect(previewSentence('night_audit')).toBe('Preview: Home as a Night audit sees it. Numbers are yours.');
    expect(profileSegment('hod')).toBe('HOD');
    expect(profilePhrase('employee')).toBe('an Employee');
  });

  it('goes back to the person\'s own layout when they pick it again, without asking for ?as=', async () => {
    const { server } = await openHomeTab({ answer: answerFor });
    await screen.findByText('14 exit passes waiting');
    await fireEvent.press(screen.getByRole('radio', { name: 'Employee' }));
    await screen.findByTestId('home-preview-banner');

    await fireEvent.press(screen.getByRole('radio', { name: 'Admin' }));

    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('home-preview-banner')).toBeNull());
    expect(useViewAsStore.getState().profile).toBeNull();
    // The own layout was already in the cache: it was not asked for again by the switch.
    expect(homeAsks(server).filter((as) => as === undefined)).toHaveLength(1);
  });

  it('keeps the control and the screen where they were when the other layout cannot be loaded, and says so', async () => {
    const { server } = await openHomeTab({ answer: answerFor });
    await screen.findByText('14 exit passes waiting');
    server.get('/home', (request) => (request.query.as ? apiError('server_error', 'Server error', 500) : ok(admin)));

    await fireEvent.press(screen.getByRole('radio', { name: 'Security' }));

    await waitFor(() => expect(homeAsks(server)).toContain('security'));
    // Still on the admin layout, with the control to try again.
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Admin' })).toHaveProp('accessibilityState', expect.objectContaining({ checked: true })));
    expect(screen.getByText('14 exit passes waiting')).toBeTruthy();
    expect(screen.queryByTestId('home-preview-banner')).toBeNull();
    expect(useViewAsStore.getState().profile).toBeNull();
    expect(await screen.findByText(errorSentence({ code: 'server_error', status: 500, message: 'Server error' }))).toBeTruthy();
  });

  it('is gone after a sign-out: the next person starts on their own layout', async () => {
    await openHomeTab({ answer: answerFor });
    await screen.findByText('14 exit passes waiting');
    await fireEvent.press(screen.getByRole('radio', { name: 'Head of Department' }));
    await screen.findByTestId('home-preview-banner');
    expect(useViewAsStore.getState().profile).toBe('hod');

    await act(async () => {
      await wipeUserData();
    });

    expect(useViewAsStore.getState().profile).toBeNull();
  });

  it('stops previewing when the capability goes away', async () => {
    await openHomeTab({ answer: answerFor, caps: ADMIN_CAPS.filter((cap) => cap !== 'home.view_as') });
    await screen.findByText('14 exit passes waiting');

    // A stored choice without the capability is not used and is dropped.
    await act(async () => {
      useViewAsStore.getState().choose('hod');
    });
    await waitFor(() => expect(useViewAsStore.getState().profile).toBeNull());
  });
});
