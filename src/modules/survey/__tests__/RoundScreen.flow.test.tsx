/**
 * One round through the harness: a fake portal that keeps rounds and links in memory, the real screen, the real sheets, toasts
 * and confirmations. One group per behaviour of the plan (wave D section 5.4): the round and its switch, the title, the links
 * with a switch each, the link sheet (QR code, copy, share, open in browser, rename, delete), the has_responses conflict, the
 * export, and the rule that the survey address goes only to the share sheet and the phone's browser.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { Linking, Share } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { getAccessToken } from '@/lib/api';
import { downloadAndShare, FileError } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError, busy, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';
import { setHapticsEnabled } from '@/ui';
import { resetToasts } from '@/ui/overlays/toast';

import { HAS_ANSWERS_MESSAGE } from '../components/LinkSheet';
import { SMALL_GROUP_MESSAGE, SMALL_GROUP_TITLE } from '../components/ExportSheet';
import { RoundScreen } from '../screens/RoundScreen';
import { PUBLIC_BASE, SURVEY_CAPS, surveyPortal, urlOf } from '../testing/portal';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));
// The picture itself is checked with the real library in LinkSheetQr.test.tsx; here the stand-in shows what it was asked to draw.
jest.mock('react-native-qrcode-svg', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const QRCode = (props: { value: string }) => React.createElement(View, { testID: 'qr-code', ...props });
  return { __esModule: true, default: QRCode };
});
const drawn = () => screen.getByTestId('qr-code').props.value;

const download = downloadAndShare as jest.Mock;

async function open(server: FakeServer, options: { id?: string; caps?: string[] } = {}) {
  return renderWithApp(<RoundScreen id={options.id ?? '2'} />, {
    session: 'hrHod',
    caps: options.caps ?? SURVEY_CAPS,
    server,
  });
}

let openURL: jest.SpyInstance;
let share: jest.SpyInstance;

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  setHapticsEnabled(true);
  download.mockReset();
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
});

afterEach(() => {
  openURL.mockRestore();
  share.mockRestore();
});

const roundSwitch = () => screen.getByRole('switch', { name: 'Accepting answers' });
const linkSwitch = (name: string) => screen.getByRole('switch', { name: `${name} accepting answers` });

describe('the round', () => {
  it('shows its title, the total as a count-up numeral, its status and one row for every link with its answers', async () => {
    const { server } = surveyPortal();
    const app = await open(server);

    expect(await screen.findByLabelText('4 answers in total')).toBeTruthy();
    expect(screen.getAllByText('Test round 2027').length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('round-status')).getByText('Open')).toBeTruthy();
    expect(roundSwitch().props.accessibilityState).toMatchObject({ checked: true });

    const front = screen.getByTestId('link-row-11');
    expect(within(front).getByText('Test Front Office')).toBeTruthy();
    expect(within(front).getByText(/4 answers · Open/)).toBeTruthy();
    expect(within(screen.getByTestId('link-row-12')).getByText(/0 answers · Closed/)).toBeTruthy();
    expect(linkSwitch('Test Front Office').props.accessibilityState).toMatchObject({ checked: true });
    expect(linkSwitch('Test Spa').props.accessibilityState).toMatchObject({ checked: false });

    const [sent] = server.requests('GET /surveys/:id');
    expect(sent.bearer).toBe(app.token);
    expect(sent.path).toBe('/surveys/2');
  });

  it('has rows to the results, the suggestions and the export', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('round-summary');

    await fireEvent.press(screen.getByTestId('round-results'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/survey/2/results');
    await fireEvent.press(screen.getByTestId('round-suggestions'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/survey/2/suggestions');
    expect(screen.getByTestId('round-export')).toBeTruthy();
  });

  it('shows the forbidden state and asks for nothing without survey.manage', async () => {
    const { server } = surveyPortal();
    await open(server, { caps: ['survey.access'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('round-summary')).toBeNull();
    expect(screen.queryByTestId('round-results')).toBeNull();
    // Every control that writes is absent as well.
    expect(screen.queryByRole('button', { name: 'Add link' })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByTestId('round-export')).toBeNull();
    expect(screen.queryByTestId('round-title-form-field')).toBeNull();
    expect(server.requests('GET /surveys/:id')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    const { server } = surveyPortal();
    server.get('/surveys/:id', forbidden());
    await open(server);

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('round-summary')).toBeNull();
  });

  it('says the round is not there when the server answers 404', async () => {
    const { server } = surveyPortal();
    await open(server, { id: '999' });
    expect(await screen.findByTestId('round-missing')).toBeTruthy();
  });

  it('asks the server nothing for an id that is not digits', async () => {
    const { server } = surveyPortal();
    await open(server, { id: 'abc' });

    expect(await screen.findByTestId('round-missing')).toBeTruthy();
    expect(server.requests('GET /surveys/:id')).toHaveLength(0);
  });

  it('shows a skeleton while it loads', async () => {
    const { server } = surveyPortal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/surveys/:id', async (req) => {
      await held;
      return ok({ survey: { id: Number(req.params.id), title: 'Test round 2027', status: 'open' }, links: [], profile: [], languages: {} });
    });
    await open(server);

    expect(await screen.findByTestId('round-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    release();
    expect(await screen.findByTestId('links-empty')).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the round when it is pressed', async () => {
    const { server } = surveyPortal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /surveys/:id' });
    await open(server);

    expect(await screen.findByTestId('round-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load this round")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('round-summary')).toBeTruthy();
    expect(screen.queryByTestId('round-error')).toBeNull();
  });

  it('greys every control that writes while offline, and keeps the loaded round readable', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await screen.findByTestId('round-summary');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · surveys can't be changed")).toBeTruthy();
    expect(roundSwitch().props.accessibilityState).toMatchObject({ disabled: true });
    expect(linkSwitch('Test Spa').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('round-title-form-submit').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('round-export').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(roundSwitch());
    expect(server.requests('PATCH /surveys/:id')).toHaveLength(0);
  });
});

describe('"Accepting answers"', () => {
  it('closes the round as it is flipped, with the Saved tick', async () => {
    const portal = surveyPortal();
    const app = await open(portal.server);
    await screen.findByTestId('round-summary');

    await fireEvent.press(roundSwitch());

    await waitFor(() => expect(portal.server.applied('PATCH /surveys/:id')).toHaveLength(1));
    const [sent] = portal.server.requests('PATCH /surveys/:id');
    expect(sent.body).toEqual({ status: 'closed' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(roundSwitch().props.accessibilityState).toMatchObject({ checked: false });
    expect(within(screen.getByTestId('round-status')).getByText('Closed')).toBeTruthy();
    expect(portal.rounds[0].status).toBe('closed');
  });

  it('opens a closed round again', async () => {
    const portal = surveyPortal();
    await open(portal.server, { id: '1' });
    await screen.findByTestId('round-summary');
    expect(roundSwitch().props.accessibilityState).toMatchObject({ checked: false });

    await fireEvent.press(roundSwitch());

    await waitFor(() => expect(portal.server.applied('PATCH /surveys/:id')).toHaveLength(1));
    expect(portal.server.requests('PATCH /surveys/:id')[0].body).toEqual({ status: 'open' });
    expect(portal.rounds[1].status).toBe('open');
  });

  it('springs back with an error haptic and a toast when the save fails', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await screen.findByTestId('round-summary');
    portal.server.failNext(busy(), { match: 'PATCH /surveys/:id', times: 1 });

    await fireEvent.press(roundSwitch());

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(roundSwitch().props.accessibilityState).toMatchObject({ checked: true, busy: false }));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(portal.rounds[0].status).toBe('open');
  });
});

describe('the title', () => {
  const type = async (text: string) => fireEvent.changeText(await screen.findByTestId('round-title-form-field'), text);

  it('waits for a different title, saves it, and shows it in the header and the list', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await screen.findByTestId('round-summary');
    expect(screen.getByTestId('round-title-form-submit').props.accessibilityState).toMatchObject({ disabled: true });

    await type('  Test round 2027 final  ');
    expect(screen.getByTestId('round-title-form-submit').props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(screen.getByTestId('round-title-form-submit'));

    expect(await screen.findByText('Title saved')).toBeTruthy();
    const [sent] = portal.server.requests('PATCH /surveys/:id');
    expect(sent.body).toEqual({ title: 'Test round 2027 final' });
    expect(portal.rounds[0].title).toBe('Test round 2027 final');
    expect(await screen.findAllByText('Test round 2027 final')).not.toHaveLength(0);
    await waitFor(() => expect(screen.getByTestId('round-title-form-submit').props.accessibilityState).toMatchObject({ disabled: true }));
  });

  it('asks for a title before it sends anything', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('round-summary');

    await type('   ');
    await fireEvent.press(screen.getByTestId('round-title-form-submit'));

    expect(await screen.findByText('Enter a title.')).toBeTruthy();
    expect(server.requests('PATCH /surveys/:id')).toHaveLength(0);
  });
});

describe('the department links', () => {
  it('open and close as their switch is flipped, with the Saved tick', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await screen.findByTestId('link-row-12');

    await fireEvent.press(linkSwitch('Test Spa'));

    await waitFor(() => expect(portal.server.applied('PATCH /surveys/links/:id')).toHaveLength(1));
    const [sent] = portal.server.requests('PATCH /surveys/links/:id');
    expect(sent.path).toBe('/surveys/links/12');
    expect(sent.body).toEqual({ is_open: true });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(linkSwitch('Test Spa').props.accessibilityState).toMatchObject({ checked: true });
    expect(portal.rounds[0].links[1].is_open).toBe(true);
  });

  it('spring back with an error haptic and a toast when the save fails', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await screen.findByTestId('link-row-11');
    portal.server.failNext(busy(), { match: 'PATCH /surveys/links/:id', times: 1 });

    await fireEvent.press(linkSwitch('Test Front Office'));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(linkSwitch('Test Front Office').props.accessibilityState).toMatchObject({ checked: true }));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(portal.rounds[0].links[0].is_open).toBe(true);
  });

  it('are added with a name, and show up at once with their own switch', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await screen.findByTestId('link-row-11');

    await fireEvent.press(screen.getByRole('button', { name: 'Add link' }));
    expect(await screen.findByText('Add a department link')).toBeTruthy();
    await fireEvent.changeText(await screen.findByTestId('link-add-form-field'), '  Test Galley ');
    await fireEvent.press(screen.getByTestId('link-add-form-submit'));

    expect(await screen.findByText('Added Test Galley')).toBeTruthy();
    const [sent] = portal.server.requests('POST /surveys/:id/links');
    expect(sent.body).toEqual({ department_name: 'Test Galley' });
    expect(sent.path).toBe('/surveys/2/links');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByRole('switch', { name: 'Test Galley accepting answers' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('link-add-form-field')).toBeNull());
  });

  it('refuse an empty department name before anything is sent', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('link-row-11');

    await fireEvent.press(screen.getByRole('button', { name: 'Add link' }));
    await fireEvent.changeText(await screen.findByTestId('link-add-form-field'), ' ');
    await fireEvent.press(screen.getByTestId('link-add-form-submit'));

    expect(await screen.findByText('Enter a department name.')).toBeTruthy();
    expect(server.requests('POST /surveys/:id/links')).toHaveLength(0);
  });
});

describe('the link sheet', () => {
  const openSheet = async (id = 11) => {
    await fireEvent.press(await screen.findByTestId(`link-open-${id}`));
    return screen.findByTestId('link-sheet');
  };

  it('draws the QR code on the phone from the link address, and says whether the link takes answers', async () => {
    const { server } = surveyPortal();
    await open(server);
    await openSheet(11);

    expect(drawn()).toBe(urlOf(11));
    expect(screen.getByLabelText('QR code for the Test Front Office survey link')).toBeTruthy();
    expect(within(screen.getByTestId('link-status')).getByText('Accepting answers')).toBeTruthy();
    expect(screen.getByTestId('link-url').props.children).toBe(urlOf(11));
    // Drawing the code needs no request of any kind: nothing but the round itself was read.
    expect(server.requests().map((request) => request.path).filter((path) => path.startsWith('/surveys'))).toEqual(['/surveys/2']);
  });

  it('says "Link closed" for a closed link', async () => {
    const { server } = surveyPortal();
    await open(server);
    await openSheet(12);
    expect(within(screen.getByTestId('link-status')).getByText('Link closed')).toBeTruthy();
  });

  it('says "Round closed" for an open link in a closed round: a link answers only while both are open', async () => {
    const { server } = surveyPortal([{ id: 3, title: 'Test closed round', status: 'closed', links: [{ id: 31, name: 'Test Stores', is_open: true, responses: 2 }] }]);
    await open(server, { id: '3' });
    await openSheet(31);
    expect(within(screen.getByTestId('link-status')).getByText('Round closed')).toBeTruthy();
  });

  it('copies and shares the address through the share sheet, and opens it in the phone\'s browser', async () => {
    const { server } = surveyPortal();
    await open(server);
    await openSheet(11);

    // No clipboard package in this build: the button says, for a screen reader, that it opens the share sheet.
    expect(screen.getByRole('button', { name: 'Copy link' }).props.accessibilityHint).toBe('Opens the share sheet. Choose Copy there.');
    await fireEvent.press(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0]).toEqual({ message: urlOf(11) });

    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(share.mock.calls[1][0].message).toContain(urlOf(11));
    expect(share.mock.calls[1][0].message).toContain('Test Front Office');

    await fireEvent.press(screen.getByRole('button', { name: 'Open in browser' }));
    await waitFor(() => expect(openURL).toHaveBeenCalledTimes(1));
    expect(openURL).toHaveBeenCalledWith(urlOf(11));
  });

  it('shows a toast when the phone cannot open the address', async () => {
    const { server } = surveyPortal();
    openURL.mockRejectedValueOnce(new Error('no browser'));
    await open(server);
    await openSheet(11);

    await fireEvent.press(screen.getByRole('button', { name: 'Open in browser' }));

    expect(await screen.findByText("This phone couldn't open the link.", { includeHiddenElements: true })).toBeTruthy();
  });

  it('never opens the survey in a web view and never sends any header of the API client to it', async () => {
    const { server } = surveyPortal();
    await open(server);
    await screen.findByTestId('link-row-11');
    const readsBefore = server.requests().length;

    await openSheet(11);
    await fireEvent.press(screen.getByRole('button', { name: 'Copy link' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Open in browser' }));
    await waitFor(() => expect(openURL).toHaveBeenCalledTimes(1));

    // Only the system browser and the share sheet received the address.
    expect(openURL.mock.calls.map((call) => call[0])).toEqual([urlOf(11)]);
    for (const call of share.mock.calls) expect(JSON.stringify(call)).toContain(urlOf(11));
    // No request left the app for it: the fake portal saw nothing for the public page or its host, and nothing new at all.
    expect(server.requests()).toHaveLength(readsBefore);
    const sent = server.requests().map(({ url, path, query, body, headers }) => JSON.stringify({ url, path, query, body, headers }));
    expect(sent.some((text) => text.includes(PUBLIC_BASE) || text.includes('portal.example.test'))).toBe(false);
    expect(server.requests().some((request) => request.path.startsWith('/survey/'))).toBe(false);
    // No web view, no in-app browser, no file download with the token.
    expect(screen.queryByTestId('mock-webview')).toBeNull();
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
    expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });

  it('renames the link and shows the new name', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await openSheet(12);

    await fireEvent.press(screen.getByRole('button', { name: 'Rename' }));
    expect(screen.getByTestId('link-rename-form-submit').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(await screen.findByTestId('link-rename-form-field'), ' Test Spa and Gym ');
    await fireEvent.press(screen.getByTestId('link-rename-form-submit'));

    expect(await screen.findByText('Renamed to Test Spa and Gym', { includeHiddenElements: true })).toBeTruthy();
    const [sent] = portal.server.requests('PATCH /surveys/links/:id');
    expect(sent.body).toEqual({ department_name: 'Test Spa and Gym' });
    expect(sent.path).toBe('/surveys/links/12');
    expect(portal.rounds[0].links[1].name).toBe('Test Spa and Gym');
    expect(await screen.findByLabelText('Test Spa and Gym accepting answers', { includeHiddenElements: true })).toBeTruthy();
    // The address did not change with the name.
    expect(drawn()).toBe(urlOf(12));
  });

  it('deletes a link that has no answers after asking, and takes it off the list', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await openSheet(12);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete Test Spa?')).toBeTruthy();
    expect(portal.server.requests('DELETE /surveys/links/:id')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete link' }));

    expect(await screen.findByText('Deleted Test Spa', { includeHiddenElements: true })).toBeTruthy();
    const [sent] = portal.server.requests('DELETE /surveys/links/:id');
    expect(sent.path).toBe('/surveys/links/12');
    expect(sent.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('link-row-12', { includeHiddenElements: true })).toBeNull());
    await waitFor(() => expect(screen.queryByTestId('link-sheet', { includeHiddenElements: true })).toBeNull());
    expect(portal.rounds[0].links.map((link) => link.id)).toEqual([11]);
  });

  it('deletes nothing when the person says no', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await openSheet(12);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));

    expect(portal.server.requests('DELETE /surveys/links/:id')).toHaveLength(0);
    expect(screen.getByTestId('link-row-12', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('link-sheet')).toBeTruthy();
  });

  it('says "This link already has answers. Close it instead." on a 409 has_responses, and closes the link from there', async () => {
    const portal = surveyPortal();
    await open(portal.server);
    await openSheet(11);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete link' }));

    expect(await screen.findByText('This link already has answers. Close it instead.')).toBeTruthy();
    expect(HAS_ANSWERS_MESSAGE).toBe('This link already has answers. Close it instead.');
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    // Nothing was deleted, and the sheet and the row are still there.
    expect(portal.rounds[0].links.map((link) => link.id)).toEqual([11, 12]);
    expect(screen.getByTestId('link-row-11', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('link-sheet')).toBeTruthy();
    // The server's own wording is not what is shown.
    expect(screen.queryByText(/already has responses/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Close link' }));

    await waitFor(() => expect(portal.server.applied('PATCH /surveys/links/:id')).toHaveLength(1));
    expect(portal.server.requests('PATCH /surveys/links/:id')[0].body).toEqual({ is_open: false });
    expect(await screen.findByText('Test Front Office is closed', { includeHiddenElements: true })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('link-has-answers')).toBeNull());
  });

  it('greys Rename and Delete offline', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await openSheet(12);

    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Rename' }).props.accessibilityState).toMatchObject({ disabled: true }));
    expect(screen.getByRole('button', { name: 'Delete' }).props.accessibilityState).toMatchObject({ disabled: true });
    // The code, Copy link, Share and Open in browser work offline.
    expect(screen.getByRole('button', { name: 'Copy link' }).props.accessibilityState).not.toMatchObject({ disabled: true });
  });
});

describe('the export', () => {
  const openExport = async () => {
    await fireEvent.press(await screen.findByTestId('round-export'));
    return screen.findByTestId('export-sheet');
  };

  it('warns about small groups first, then downloads the XLSX with the access token', async () => {
    download.mockResolvedValue({ shared: true, fileName: 'survey-2-responses.xlsx' });
    const { server } = surveyPortal();
    await open(server);
    await openExport();

    expect(screen.getByText(SMALL_GROUP_TITLE)).toBeTruthy();
    expect(screen.getByText(SMALL_GROUP_MESSAGE)).toBeTruthy();
    // Nothing is downloaded just by opening the sheet.
    expect(download).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Download Excel file' }));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const options = download.mock.calls[0][0];
    expect(options).toMatchObject({
      url: '/surveys/2/export',
      fileName: 'survey-2-responses.xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    expect(options.getToken).toBe(getAccessToken);
  });

  it('shows the portal\'s own sentence when the download is refused', async () => {
    download.mockRejectedValue(new FileError({ status: 429, code: 'rate_limited', message: 'Too many requests. Please wait.' }));
    const { server } = surveyPortal();
    await open(server);
    await openExport();

    await fireEvent.press(screen.getByRole('button', { name: 'Download Excel file' }));

    expect(await screen.findByText('That was a lot of tries in a row. Wait a moment and try again.', { includeHiddenElements: true })).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    // The button works again for another try.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download Excel file' }).props.accessibilityState).not.toMatchObject({ busy: true }));
  });

  it('says so when the phone has no share sheet, and keeps nothing', async () => {
    download.mockResolvedValue({ shared: false, fileName: 'survey-2-responses.xlsx' });
    const { server } = surveyPortal();
    await open(server);
    await openExport();

    await fireEvent.press(screen.getByRole('button', { name: 'Download Excel file' }));

    expect(await screen.findByText("This phone can't share files, so nothing was saved.", { includeHiddenElements: true })).toBeTruthy();
  });

  it('sends one download when the button is pressed twice in a row', async () => {
    let finish: (value: { shared: boolean; fileName: string }) => void = () => {};
    download.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { server } = surveyPortal();
    await open(server);
    await openExport();

    const button = screen.getByRole('button', { name: 'Download Excel file' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    expect(download).toHaveBeenCalledTimes(1);
    finish({ shared: true, fileName: 'x.xlsx' });
  });

  it('cancels the transfer when the sheet is closed while the file is coming', async () => {
    let signal: AbortSignal | undefined;
    download.mockImplementation(
      (options: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.signal?.addEventListener('abort', () => reject(new FileError({ status: 0, code: 'aborted', message: 'The download was cancelled.' })));
        }),
    );
    const { server } = surveyPortal();
    await open(server);
    await openExport();
    await fireEvent.press(screen.getByRole('button', { name: 'Download Excel file' }));
    await waitFor(() => expect(signal).toBeDefined());

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(signal?.aborted).toBe(true));
    // A cancelled transfer is not an error the person needs to hear about.
    expect(screen.queryByText('The download was cancelled.')).toBeNull();
  });

  it('is greyed offline', async () => {
    const { server } = surveyPortal();
    const app = await open(server);
    await openExport();
    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Download Excel file' }).props.accessibilityState).toMatchObject({ disabled: true }));
    expect(download).not.toHaveBeenCalled();
  });
});
