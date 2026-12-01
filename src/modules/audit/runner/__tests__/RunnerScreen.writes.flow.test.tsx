/**
 * The runner through the real harness against the audit stand-in gateway (task C-APP-AUD-02), for what the person changes and
 * the writes that reach the server: a note cleared, a flag set by hand and kept, an answer delivered from an earlier opening
 * that the server changed since, a refused batch sent again with "Try again", a refused photo sent again with Retry, and the
 * three online-only writes: a signature, a mark-up and a deleted photo (acceptance 4 to 6).
 *
 * The signature pad and the mark-up's picture are the kit's and the module's own work (their tests cover them): here the pad
 * gives a made-up PNG once it is tapped, and the picture with the lines is a made-up base64 text.
 */
import { fireEvent, screen, waitFor, within, act } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { apiError, ok } from '@/testing';
import { DRAFT_PREFIX } from '@/features/opskit';
import { kv } from '@/lib/storage';
import { toastStore } from '@/ui/overlays/toast';

import { TEST_META, type Row } from '../../core/testing/portal';
import { draftKey, emptyDraft, type RunnerDraft } from '../draft';
import { DELETE_PHOTO_FAILED_MESSAGE, PHOTO_DELETED_MESSAGE } from '../useRunner';
import { ANNOTATED_MESSAGE } from '../components/PhotoAnnotator';
import { FLAGGED_WORD, UNFLAG_LABEL } from '../components/QuestionView';
import { SIGNATURE_SAVED_MESSAGE } from '../components/SignatureSheet';
import { UNSENT_TITLE } from '../screens/RunnerScreen';
import { INSPECTION_ID, QUESTIONS, rawRunnerInspection, unanswered } from '../testing/fixtures';
import { openRunner } from '../testing/open';

/** The pad of the kit, made up: empty until it is tapped, then a small PNG. */
jest.mock('@/features/opskit', () => {
  const actual = jest.requireActual('@/features/opskit');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Pressable } = require('react-native') as typeof import('react-native');
  const SignaturePad = React.forwardRef(function FakePad(props: { onChange?: (url: string | null) => void }, ref) {
    const drawn = React.useRef(false);
    React.useImperativeHandle(ref, () => ({
      clear: () => {
        drawn.current = false;
      },
      isEmpty: () => !drawn.current,
      toDataUrl: async () => (drawn.current ? 'data:image/png;base64,U0lHTkVE' : null),
    }));
    return React.createElement(Pressable, {
      testID: 'fake-pad',
      accessibilityRole: 'button',
      accessibilityLabel: 'Sign',
      onPress: () => {
        drawn.current = true;
        props.onChange?.('data:image/png;base64,U0lHTkVE');
      },
    });
  });
  return { ...actual, SignaturePad };
});

/** The picture with the red lines, made up (the real one is drawn by Skia off screen). */
jest.mock('../annotation', () => {
  const actual = jest.requireActual('../annotation');
  return { ...actual, renderAnnotated: jest.fn(async () => 'TUFSS0VE') };
});

const SAVE = 'POST /audit/write/save_answers';
const GET = 'GET /audit/read/get_inspection';
const MINIBAR_PHOTO = { id: 50, answer_id: null, inspection_id: INSPECTION_ID, question_id: 110, file_path: 'https://portal.example.test/audit/photos/minibar.jpg', caption: null };
const MARKED_URL = 'https://portal.example.test/audit/photos/minibar-marked.jpg';

/** The sections with one question only, in the Room section, changed by `extra`. */
function only(id: number, extra: Row = {}): Row[] {
  const question = QUESTIONS.find((item) => item.id === id);
  if (!question) throw new Error('no such question');
  return [{ id: 11, template_id: 1, name: 'Room', sort_order: 1, repeat_enabled: 0, questions: [{ ...unanswered(question), ...extra }] }];
}

type SentAnswer = { question_id: number; answer_value: string | null; notes: string | null; is_flagged: number };
const answersOf = (body: unknown): SentAnswer[] => (body as { answers: SentAnswer[] }).answers;

describe('what the person changes', () => {
  it('clears a note the server holds: the field stays empty and the batch carries no note', async () => {
    const { server } = await openRunner({ over: { sections: only(101, { answer_value: 'Yes', answer_score: '1.00', answer_notes: 'Wet floor' }) } });
    const note = await screen.findByTestId('audit-question-evidence-area-note');
    expect(note.props.value).toBe('Wet floor');
    await fireEvent.changeText(note, '');
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1), { timeout: 4000 });
    expect(screen.getByTestId('audit-question-evidence-area-note').props.value).toBe('');
    expect(answersOf(server.applied(SAVE)[0]?.body)).toEqual([expect.objectContaining({ question_id: 101, answer_value: 'Yes', notes: null })]);
  });

  it('shows a flag with an icon and a word, and keeps a flag set by hand when an answer is chosen', async () => {
    const { server } = await openRunner({ over: { sections: only(101) } });
    await screen.findByText('Are the steps clean?');
    expect(screen.queryByTestId('audit-question-flagged')).toBeNull();
    await fireEvent.press(screen.getByTestId('audit-question-flag'));
    expect(await screen.findByTestId('audit-question-flagged')).toHaveTextContent(FLAGGED_WORD);
    expect(screen.getByTestId('audit-question-flag')).toHaveTextContent(UNFLAG_LABEL);
    expect(screen.getByTestId('audit-question-flag').props.accessibilityState).toMatchObject({ selected: true });
    // Yes is not a flagged option, and the website keeps the flag the person set.
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    await waitFor(() => expect(server.applied(SAVE).length).toBeGreaterThan(0), { timeout: 4000 });
    const last = answersOf(server.applied(SAVE).at(-1)?.body).find((answer) => answer.question_id === 101);
    expect(last).toMatchObject({ answer_value: 'Yes', is_flagged: 1 });
    expect(screen.getByTestId('audit-question-flagged')).toBeTruthy();
  });

  it('shows a flagged snagging item with the word too, not only its border', async () => {
    await openRunner({ over: { sections: only(112) } });
    await screen.findByText('Snags found');
    await fireEvent.press(screen.getByTestId('audit-question-list-item-1-flag'));
    expect(await screen.findByTestId('audit-question-list-item-1-flagged')).toHaveTextContent(FLAGGED_WORD);
    expect(screen.getByTestId('audit-question-list-item-1-flag')).toHaveTextContent(UNFLAG_LABEL);
  });
});

describe('an answer of an earlier opening', () => {
  it('is not sent again once its batch was delivered: the server\'s newer value is shown', async () => {
    // This phone sent Yes and was closed; the website changed the answer to No since. The draft still holds Yes.
    const { server } = await openRunner({
      over: { sections: only(101, { answer_value: 'No', answer_score: '0.00' }) },
      beforeShow: async () => {
        const draft: RunnerDraft = { ...emptyDraft(), answers: { 101: { answer_value: 'Yes', score: 1, is_flagged: false } }, sent: { 101: 'entry-delivered-earlier' } };
        await kv.set(DRAFT_PREFIX + draftKey(INSPECTION_ID), { v: draft });
      },
    });
    await screen.findByText('Are the steps clean?');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'No' }).props.accessibilityState).toMatchObject({ checked: true }), { timeout: 4000 });
    // Well past the 700 ms of a batch: nothing went out.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    });
    expect(server.requests(SAVE)).toHaveLength(0);
    expect(screen.getByRole('radio', { name: 'No' }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('is still sent when it was never queued', async () => {
    const { server } = await openRunner({
      over: { sections: only(101) },
      beforeShow: async () => {
        const draft: RunnerDraft = { ...emptyDraft(), answers: { 101: { answer_value: 'Yes', score: 1, is_flagged: false } } };
        await kv.set(DRAFT_PREFIX + draftKey(INSPECTION_ID), { v: draft });
      },
    });
    await screen.findByText('Are the steps clean?');
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1), { timeout: 4000 });
    expect(answersOf(server.applied(SAVE)[0]?.body)).toEqual([expect.objectContaining({ question_id: 101, answer_value: 'Yes' })]);
  });
});

describe('a write the server refused', () => {
  it('a refused batch: the banner says so, and Try again sends the answers once more', async () => {
    let calls = 0;
    const { server } = await openRunner({
      over: { sections: only(101) },
      overrides: {
        'write:save_answers': () => {
          calls += 1;
          return calls === 1 ? apiError('validation_failed', 'Check the answers.', 422) : ok({ saved: [101], rejected: [] }, TEST_META);
        },
      },
    });
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    const banner = await screen.findByTestId('audit-runner-unsent', {}, { timeout: 4000 });
    expect(banner).toHaveTextContent(UNSENT_TITLE, { exact: false });
    await fireEvent.press(within(banner).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(server.requests(SAVE)).toHaveLength(2), { timeout: 4000 });
    expect(answersOf(server.requests(SAVE)[1]?.body)).toEqual([expect.objectContaining({ question_id: 101, answer_value: 'Yes' })]);
    await waitFor(() => expect(screen.queryByTestId('audit-runner-unsent')).toBeNull());
  });

  it('a refused photo: Retry sends it again as a new upload', async () => {
    let uploads = 0;
    const { order } = await openRunner({
      over: { sections: only(110) },
      upload: () => {
        uploads += 1;
        return uploads === 1 ? apiError('bad_request', 'The upload was refused.', 400) : ok({ url: 'https://portal.example.test/audit/photos/again.jpg', photo_id: 901 }, TEST_META, 201);
      },
    });
    await screen.findByText('Take a photo of the minibar');
    const ImagePicker = jest.requireMock<typeof import('expo-image-picker')>('expo-image-picker');
    jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/camera.jpg', width: 4000, height: 3000, fileName: 'camera.jpg', type: 'image', mimeType: 'image/jpeg', size: 1000 }],
    } as unknown as Awaited<ReturnType<typeof ImagePicker.launchCameraAsync>>);
    await fireEvent.press(screen.getByTestId('audit-question-evidence-area-add'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Take a photo' }));
    expect(await screen.findByText('Upload failed', {}, { timeout: 4000 })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-question-evidence-area-photo-retry'));
    await waitFor(() => expect(order.filter((write) => write === 'upload')).toHaveLength(2), { timeout: 4000 });
    await waitFor(() => expect(screen.queryByText('Upload failed')).toBeNull());
  });
});

describe('signing, marking up a photo and deleting one, online', () => {
  it('saves a drawn signature through save_signature and reads the inspection again', async () => {
    const { server } = await openRunner({ over: { sections: only(111) }, overrides: { 'write:save_signature': () => ok({ url: 'https://portal.example.test/audit/signatures/new.png' }, TEST_META) } });
    await screen.findByText('Sign for the room');
    const reads = server.requests(GET).length;
    await fireEvent.press(screen.getByTestId('audit-question-sign'));
    await fireEvent.press(await screen.findByTestId('fake-pad'));
    await fireEvent.press(screen.getByTestId('audit-signature-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_signature')).toHaveLength(1));
    expect(server.applied('POST /audit/write/save_signature')[0]?.body).toMatchObject({ inspection_id: INSPECTION_ID, signature_data: 'data:image/png;base64,U0lHTkVE' });
    await waitFor(() => expect(toastStore.get().current?.message).toBe(SIGNATURE_SAVED_MESSAGE));
    await waitFor(() => expect(server.requests(GET).length).toBeGreaterThan(reads));
  });

  it('saves a mark-up through save_annotated_photo and shows the photo at its new address', async () => {
    let marked = false;
    const row = (): Row => rawRunnerInspection({ sections: only(110, { photos: [{ ...MINIBAR_PHOTO, file_path: marked ? MARKED_URL : MINIBAR_PHOTO.file_path }] }) });
    const { server } = await openRunner({
      over: { sections: only(110, { photos: [MINIBAR_PHOTO] }) },
      overrides: {
        'read:get_inspection': () => ok({ inspection: row() }, TEST_META),
        'write:save_annotated_photo': () => {
          marked = true;
          return ok({ new_url: MARKED_URL }, TEST_META);
        },
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-photo-open'));
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-viewer-annotate'));
    // The sheet knows its size and the photo's once both are laid out and loaded.
    await fireEvent(await screen.findByTestId('audit-annotator-frame'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 200 } } });
    await fireEvent(screen.getByTestId('audit-annotator-photo'), 'load', { source: { width: 1600, height: 1000 } });
    await act(async () => {
      fireGestureHandler(getByGestureTestId('audit-annotator-pan'), [
        { state: State.BEGAN, x: 20, y: 30 },
        { state: State.ACTIVE, x: 20, y: 30 },
        { x: 120, y: 90 },
        { state: State.END, x: 200, y: 120 },
      ]);
    });
    await fireEvent.press(screen.getByTestId('audit-annotator-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_annotated_photo')).toHaveLength(1));
    expect(server.applied('POST /audit/write/save_annotated_photo')[0]?.body).toEqual({ photo_id: 50, image_data: 'TUFSS0VE' });
    await waitFor(() => expect(toastStore.get().current?.message).toBe(ANNOTATED_MESSAGE));
    await waitFor(() => expect(String(screen.getByTestId('audit-question-evidence-area-photo-image').props.source.uri)).toContain('minibar-marked.jpg'));
  });

  it('deletes a photo the server holds through delete_inspection_photo, and it leaves the screen', async () => {
    let deleted = false;
    const { server } = await openRunner({
      over: { sections: only(110, { photos: [MINIBAR_PHOTO] }) },
      overrides: {
        'read:get_inspection': () => ok({ inspection: rawRunnerInspection({ sections: only(110, { photos: deleted ? [] : [MINIBAR_PHOTO] }) }) }, TEST_META),
        'write:delete_inspection_photo': () => {
          deleted = true;
          return ok({ deleted: true }, TEST_META);
        },
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-photo-remove'));
    await screen.findByText('Delete this photo?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.applied('POST /audit/write/delete_inspection_photo')).toHaveLength(1));
    expect(server.applied('POST /audit/write/delete_inspection_photo')[0]?.body).toEqual({ photo_id: 50 });
    await waitFor(() => expect(toastStore.get().current?.message).toBe(PHOTO_DELETED_MESSAGE));
    expect(screen.queryByTestId('audit-question-evidence-area-photo')).toBeNull();
  });

  it('puts the photo back when the server refuses the delete', async () => {
    await openRunner({
      over: { sections: only(110, { photos: [MINIBAR_PHOTO] }) },
      overrides: { 'write:delete_inspection_photo': () => apiError('server_error', 'Something went wrong.', 500) },
    });
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-photo-remove'));
    await screen.findByText('Delete this photo?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(DELETE_PHOTO_FAILED_MESSAGE), { timeout: 8000 });
    expect(screen.getByTestId('audit-question-evidence-area-photo')).toBeTruthy();
  });
});
