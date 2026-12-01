/**
 * The report of an inspection through the real harness (task C-APP-AUD-02; acceptance 10): what it shows, the PDF that is
 * never started twice by itself, the e-mail behind its confirmation with what the website offers, and the sending's status.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { env } from '@/env';
import { DRAFT_PREFIX } from '@/features/opskit';
import { downloadAndShare } from '@/lib/files';
import { kv } from '@/lib/storage';
import { apiError, notFound, ok } from '@/testing';
import { toastStore } from '@/ui/overlays/toast';

import { ADMIN_CAPS } from '../../core/testing/open';
import { TEST_META } from '../../core/testing/fixtures';
import { draftKey, emptyDraft, type RunnerDraft } from '../draft';
import { OFFLINE_NOT_KEPT_MESSAGE } from '../screens/ReportScreen';
import { INSPECTION_ID, rawCompletedInspection } from '../testing/fixtures';
import { openReport } from '../testing/open';

// The download itself is the kit's (its own tests cover it): here it is counted, so the report is seen to start one PDF.
jest.mock('@/lib/files', () => {
  const actual = jest.requireActual('@/lib/files');
  return { ...actual, downloadAndShare: jest.fn() };
});
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;

const SEND = 'POST /audit/write/send_inspection_report';
const STATUS = 'GET /audit/read/inspection_report_status';

/** Opens the e-mail sheet and confirms the send. */
async function sendReport(): Promise<void> {
  await screen.findByTestId('audit-report-title');
  await fireEvent.press(screen.getByTestId('audit-report-send'));
  await screen.findByTestId('audit-send-report-to');
  await fireEvent.press(screen.getByTestId('audit-send-report-send'));
  await screen.findByText('Send this report by e-mail?');
}

describe('the report', () => {
  it('shows the header, the score, the status, the sections with their answers, the flagged items, the photos and the signature', async () => {
    await openReport();
    expect(await screen.findByTestId('audit-report-title')).toHaveTextContent('Test template - 24 Nov 2026');
    expect(screen.getByTestId('audit-report-subtitle')).toHaveTextContent('Test Inspector · Test Villa 101');
    expect(screen.getByTestId('audit-report-score')).toBeTruthy();
    expect(screen.getByTestId('audit-report-status')).toBeTruthy();
    expect(screen.getByTestId('audit-report-points')).toHaveTextContent('7.04 / 8', { exact: false });
    // The flagged items: a No, with the action linked to it.
    expect(screen.getByTestId('audit-report-flag-102')).toHaveTextContent('Is the rail fixed?', { exact: false });
    expect(screen.getByTestId('audit-report-flag-102')).toHaveTextContent('Open', { exact: false });
    expect(screen.queryByTestId('audit-report-flag-101')).toBeNull();
    // The answers as the website stores them, read back into words.
    expect(screen.getByTestId('audit-report-value-101')).toHaveTextContent('Yes');
    expect(screen.getByTestId('audit-report-value-102')).toHaveTextContent('No');
    expect(screen.getByText('Note: Rail is loose')).toBeTruthy();
    expect(screen.getByTestId('audit-report-value-103')).toHaveTextContent('Test Door 2');
    expect(screen.getByTestId('audit-report-value-105')).toHaveTextContent('Kettle, Safe');
    // An answer that was never given says so.
    expect(screen.getByTestId('audit-report-value-104')).toHaveTextContent('Not answered');
    expect(screen.getByTestId('audit-report-photos-102')).toBeTruthy();
    expect(screen.getByTestId('audit-report-signature-5')).toHaveTextContent('Test Inspector', { exact: false });
  });

  it('says the inspection is gone when the server answers 404', async () => {
    await openReport({ overrides: { 'read:get_inspection': () => notFound('Not found') } });
    expect(await screen.findByText('This inspection no longer exists')).toBeTruthy();
    expect(screen.queryByTestId('audit-report-actions')).toBeNull();
  });
});

describe('the pictures of the report', () => {
  // The portal serves its files to signed-in people only. The audit answers `file_path` as a path on the portal, or as an address on
  // another host (an ibb.co upload): the first is loaded with the person's bearer, the second never gets it.
  const photo = (id: number, filePath: string) => ({ id, answer_id: 9, inspection_id: INSPECTION_ID, question_id: 102, file_path: filePath, caption: null, created_at: '2026-11-24 09:40:00' });

  function withPictures(): Record<string, unknown> {
    const base = rawCompletedInspection();
    const sections = (base.sections as Record<string, unknown>[]).map((section) => ({
      ...section,
      questions: (section.questions as Record<string, unknown>[]).map((question) =>
        question.id === 102 ? { ...question, photos: [photo(50, 'audit/photos/inspections/rail.jpg'), photo(51, 'https://i.ibb.co/abc123/rail-2.jpg')] } : question,
      ),
    }));
    const signature = { ...(base.signatures as Record<string, unknown>[])[0], file_path: 'audit/signatures/sig.png' };
    return { sections, signatures: [signature] };
  }

  it('shows a photo whose file_path is a path on the portal as an absolute address with the Authorization header', async () => {
    const { app } = await openReport({ over: withPictures() });
    await screen.findByTestId('audit-report-title');

    const first = await screen.findAllByTestId('audit-report-photos-102-image', { includeHiddenElements: true });
    expect(first[0]?.props.source).toEqual({
      uri: `${env.webBase}/audit/photos/inspections/rail.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
  });

  it('loads a photo on another host as it is, with no header: the token never leaves the portal', async () => {
    await openReport({ over: withPictures() });
    await waitFor(() => expect(screen.getAllByTestId('audit-report-photos-102-image', { includeHiddenElements: true })).toHaveLength(2));
    const images = screen.getAllByTestId('audit-report-photos-102-image', { includeHiddenElements: true });
    expect(images[1]?.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/rail-2.jpg' });
    expect(images[1]?.props.source).not.toHaveProperty('headers');
  });

  it('opens a photo of the report full screen when it is pressed, at that photo, loaded with the bearer', async () => {
    const { app } = await openReport({ over: withPictures() });
    await screen.findByTestId('audit-report-title');
    const tiles = await screen.findAllByTestId('audit-report-photos-102-open');
    expect(tiles).toHaveLength(2);
    expect(tiles[1]?.props.accessibilityRole).toBe('imagebutton');
    expect(tiles[1]?.props.accessibilityLabel).toMatch(/^Photo 2 of 2, .*, opens full screen$/);

    await fireEvent.press(tiles[1]);
    const viewer = await screen.findByTestId('audit-report-photos-102-viewer');
    expect(viewer).toBeTruthy();
    expect(screen.getByTestId('audit-report-photos-102-viewer-count', { includeHiddenElements: true }).props.children).toBe('2 of 2');
    expect(screen.getByTestId('audit-report-photos-102-viewer-image-1', { includeHiddenElements: true }).props.source).toEqual({ uri: 'https://i.ibb.co/abc123/rail-2.jpg' });
    expect(screen.getByTestId('audit-report-photos-102-viewer-image-0', { includeHiddenElements: true }).props.source).toEqual({
      uri: `${env.webBase}/audit/photos/inspections/rail.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
    // Read-only: no Mark up on the report.
    expect(screen.queryByRole('button', { name: 'Mark up' })).toBeNull();
  });

  it('shows a signature whose file_path is a path on the portal with the Authorization header', async () => {
    const { app } = await openReport({ over: withPictures() });
    const image = await screen.findByTestId('audit-report-signature-5-image', { includeHiddenElements: true });
    expect(image.props.source).toEqual({
      uri: `${env.webBase}/audit/signatures/sig.png`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
  });
});

describe('Share PDF', () => {
  it('is offered with the note that it can take a while, asks for the website\'s PDF once, and never starts a failed one again', async () => {
    await openReport();
    expect(await screen.findByText('The PDF can take a while to prepare. If it fails, tap again: we never start it twice for you.')).toBeTruthy();
    download.mockRejectedValueOnce(Object.assign(new Error('The PDF could not be built.'), { status: 500, code: 'server_error', message: 'The PDF could not be built.' }));
    await fireEvent.press(await screen.findByTestId('audit-report-pdf-button'));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0]?.[0]).toMatchObject({ url: '/audit/inspections/1/pdf', fileName: 'Test template - 24 Nov 2026_24.11.2026.pdf', mime: 'application/pdf' });
    await screen.findByText('The PDF could not be built.');
    // Nothing starts the build again by itself, not even after the client's own waits.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('is dimmed while the phone is offline: the PDF is read from the portal', async () => {
    await openReport({ offline: true });
    const button = await screen.findByTestId('audit-report-pdf-button');
    await waitFor(() => expect(button.props.accessibilityState).toMatchObject({ disabled: true }));
    expect(button.props.accessibilityHint).toBe('Needs a connection');
  });
});

describe('Send report by e-mail', () => {
  it('is sent behind a confirmation, to the recipients the website offers, and the sending is followed until it is sent', async () => {
    const { server, sends, statusReads } = await openReport();
    await screen.findByTestId('audit-report-title');
    await fireEvent.press(screen.getByTestId('audit-report-send'));
    // The saved e-mail template of the inspection's template: recipients, subject and text with the placeholders filled in.
    const to = await screen.findByTestId('audit-send-report-to');
    expect(to.props.value).toBe('quality@example.test, manager@example.test');
    expect(screen.getByTestId('audit-send-report-subject').props.value).toBe('Test template - 24 Nov 2026 for 24 Nov 2026');
    expect(screen.getByTestId('audit-send-report-message').props.value).toBe('Score 88%. Done by Test Inspector at Test Villa 101.');
    expect(screen.getByTestId('audit-send-report-file')).toHaveTextContent('Test template - 24 Nov 2026_24.11.2026.pdf will be attached', { exact: false });

    await fireEvent.press(screen.getByTestId('audit-send-report-send'));
    await screen.findByText('Send this report by e-mail?');
    await screen.findByText('To quality@example.test, manager@example.test. The PDF is attached.', { exact: false });
    // Nothing leaves before the person confirms.
    expect(server.requests(SEND)).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(sends).toHaveLength(1));
    expect(sends[0]).toEqual({
      inspection_id: INSPECTION_ID,
      to: 'quality@example.test, manager@example.test',
      subject: 'Test template - 24 Nov 2026 for 24 Nov 2026',
      message: 'Score 88%. Done by Test Inspector at Test Villa 101.',
    });
    expect(server.requests(SEND)[0]?.idempotencyKey).toBeTruthy();

    // The status of the sending: building, then sent.
    expect(await screen.findByText('Sending · 40%')).toBeTruthy();
    expect(await screen.findByText('Building the PDF')).toBeTruthy();
    expect(await screen.findByText('Sent', {}, { timeout: 6000 })).toBeTruthy();
    expect(statusReads()).toBe(2);
    const reads = server.requests(STATUS);
    expect(reads[0]?.query).toMatchObject({ token: 'tok-1' });
  });

  it('is not sent offline: the person is told why, and is not asked to confirm what cannot happen', async () => {
    const { server } = await openReport({ offline: true });
    await screen.findByTestId('audit-report-title');
    await fireEvent.press(screen.getByTestId('audit-report-send'));
    // Nothing can be read offline, so the website's saved recipients are not known: the person types one.
    await fireEvent.changeText(await screen.findByTestId('audit-send-report-to'), 'quality@example.test');
    await fireEvent.press(screen.getByTestId('audit-send-report-send'));
    // Said in a toast, read from its store as the sheets' own tests do (a sheet is open).
    await waitFor(() => expect(toastStore.get().current?.message).toBe('You need a connection to send the report by e-mail.'));
    expect(screen.queryByText('Send this report by e-mail?')).toBeNull();
    expect(server.requests(SEND)).toHaveLength(0);
  });

  it('is refused for an address that is not one, with a sentence under the field', async () => {
    const { server } = await openReport();
    await screen.findByTestId('audit-report-title');
    await fireEvent.press(screen.getByTestId('audit-report-send'));
    const to = await screen.findByTestId('audit-send-report-to');
    await fireEvent.changeText(to, 'not an address');
    await fireEvent.press(screen.getByTestId('audit-send-report-send'));
    expect(await screen.findByText('Enter e-mail addresses like name@example.test, separated by commas.')).toBeTruthy();
    expect(screen.queryByText('Send this report by e-mail?')).toBeNull();
    expect(server.requests(SEND)).toHaveLength(0);
  });

  it('says "queued, progress unknown" when the server answers a replay, and asks nothing about it', async () => {
    const { server, statusReads } = await openReport({ overrides: { 'write:send_inspection_report': () => ok(null, { replayed: true, refetch: true }) } });
    await sendReport();
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Queued, progress unknown')).toBeTruthy();
    expect(statusReads()).toBe(0);
    expect(server.requests(STATUS)).toHaveLength(0);
  });

  it('says when the sending failed, with the server\'s sentence', async () => {
    await openReport({ overrides: { 'read:inspection_report_status': () => ok({ state: { status: 'error', stage: 'smtp', percent: 80, message: 'The mail server refused the message.', sent_to: 2 } }, { tz: 'Indian/Maldives' }) } });
    await sendReport();
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Could not be sent')).toBeTruthy();
    expect(await screen.findByText('The mail server refused the message.')).toBeTruthy();
  });

  it('is offered only to a person who may record inspections; the PDF is for everybody', async () => {
    await openReport({ caps: ['audit.access', 'audit.menu'] });
    await screen.findByTestId('audit-report-title');
    expect(screen.queryByTestId('audit-report-send')).toBeNull();
    expect(screen.getByTestId('audit-report-pdf-button')).toBeTruthy();
  });

  it('reuses one Idempotency-Key when the send gets no durable answer, and a new one after a 4xx', async () => {
    let calls = 0;
    const { server } = await openReport({
      overrides: {
        'write:send_inspection_report': () => {
          calls += 1;
          if (calls === 1) return apiError('server_error', 'No answer came back.', 503);
          if (calls === 2) return apiError('validation_failed', 'That address was refused.', 422);
          return ok({ token: 'tok-2', sent_to: 2 }, TEST_META);
        },
      },
    });
    const confirmSend = async (): Promise<void> => {
      await fireEvent.press(screen.getByTestId('audit-send-report-send'));
      await screen.findByText('Send this report by e-mail?');
      await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    };
    await screen.findByTestId('audit-report-title');
    await fireEvent.press(screen.getByTestId('audit-report-send'));
    await screen.findByTestId('audit-send-report-to');
    await confirmSend();
    await waitFor(() => expect(server.requests(SEND)).toHaveLength(1));
    const first = server.requests(SEND)[0]?.idempotencyKey;
    expect(first).toBeTruthy();
    await confirmSend();
    await waitFor(() => expect(server.requests(SEND)).toHaveLength(2));
    expect(server.requests(SEND)[1]?.idempotencyKey).toBe(first);
    await confirmSend();
    await waitFor(() => expect(server.requests(SEND)).toHaveLength(3));
    expect(server.requests(SEND)[2]?.idempotencyKey).toBeTruthy();
    expect(server.requests(SEND)[2]?.idempotencyKey).not.toBe(first);
  });
});

describe('Edit inspection', () => {
  it('is not offered without audit.all', async () => {
    await openReport();
    await screen.findByTestId('audit-report-title');
    expect(screen.queryByRole('button', { name: 'Edit inspection' })).toBeNull();
  });

  it('is offered to a person who holds audit.all, and opens the runner', async () => {
    const { app } = await openReport({ caps: ADMIN_CAPS });
    await screen.findByTestId('audit-report-title');
    await fireEvent.press(screen.getByRole('button', { name: 'Edit inspection' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/audit/run/1');
  });
});

describe('what is still on its way', () => {
  it('says the report shows what the server holds while the inspection is being completed from this phone', async () => {
    const { app } = await openReport({ offline: true });
    await screen.findByTestId('audit-report-title');
    await app.outbox().enqueue({ module: 'audit', kind: 'inspection.complete', method: 'POST', path: '/audit/write/complete_inspection', body: { inspection_id: INSPECTION_ID } });
    expect(await screen.findByTestId('audit-report-completing')).toBeTruthy();
  });
});

describe('a report the phone never opened', () => {
  it('says so while offline, with Try again, instead of a skeleton that never ends', async () => {
    await openReport({ offline: true, nothingKept: true });
    expect(await screen.findByText(OFFLINE_NOT_KEPT_MESSAGE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTestId('audit-report-loading')).toBeNull();
  });
});

describe('the draft of the inspection', () => {
  const stored = (): string => DRAFT_PREFIX + draftKey(INSPECTION_ID);

  it('leaves the phone once the inspection is completed and nothing of it waits in the outbox', async () => {
    await openReport({
      beforeShow: async () => {
        const draft: RunnerDraft = { ...emptyDraft(), answers: { 101: { answer_value: 'Yes', score: 1, is_flagged: false } }, notes: { 102: 'Rail is loose' }, sent: { 101: 'entry-delivered' } };
        await kv.set(stored(), { v: draft });
      },
    });
    await screen.findByTestId('audit-report-title');
    await waitFor(async () => expect(await kv.get(stored())).toBeNull());
  });

  it('stays while the Complete of the inspection still waits', async () => {
    const { app } = await openReport({
      offline: true,
      beforeShow: async (opened) => {
        const draft: RunnerDraft = { ...emptyDraft(), answers: { 101: { answer_value: 'Yes', score: 1, is_flagged: false } } };
        await kv.set(stored(), { v: draft });
        await opened.outbox().enqueue({ module: 'audit', kind: 'inspection.complete', method: 'POST', path: '/audit/write/complete_inspection', body: { inspection_id: INSPECTION_ID } });
      },
    });
    await screen.findByTestId('audit-report-completing');
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await kv.get(stored())).not.toBeNull();
    expect((await app.outbox().list({ module: 'audit' })).length).toBe(1);
  });
});
