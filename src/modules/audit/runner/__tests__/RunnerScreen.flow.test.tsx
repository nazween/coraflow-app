/**
 * The runner through the real harness against the audit stand-in gateway (task C-APP-AUD-02): who may open it (acceptance 11),
 * the offline run with one batch, one upload and the Complete in order (acceptance 9), the readable error of a missing photo
 * or note with and without Reduce Motion (acceptance 3), and the two refusals of the core (acceptance 8).
 */
import { AccessibilityInfo } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { apiError, conflict, ok } from '@/testing';
import { kv } from '@/lib/storage';
import { DRAFT_PREFIX } from '@/features/opskit';
import { setSystemReduceMotion } from '@/ui/primitives/testing';
import { toastStore } from '@/ui/overlays/toast';

import { accessKey, inspectionKey } from '../api';
import { draftKey } from '../draft';
import { COMPLETING_OFFLINE_MESSAGE, DELETE_PHOTO_OFFLINE_MESSAGE } from '../useRunner';
import { ANNOTATE_EMPTY_MESSAGE, ANNOTATE_OFFLINE_MESSAGE } from '../components/PhotoAnnotator';
import { EVIDENCE_MESSAGE, REQUIRED_MESSAGE, SAVED_OFFLINE_WORD } from '../components/QuestionView';
import { OFFLINE_NOT_KEPT_MESSAGE } from '../screens/RunnerScreen';
import { SIGNATURE_EMPTY_MESSAGE, SIGNATURE_OFFLINE_MESSAGE } from '../components/SignatureSheet';
import type { Row } from '../../core/testing/portal';
import { INSPECTION_ID, QUESTIONS, rawRunnerInspection, unanswered } from '../testing/fixtures';
import { openRunner } from '../testing/open';

const REPORT = '/m/audit/report/1';

/** Where the kit keeps the draft of the inspection on the phone. */
const storedDraft = (): string => DRAFT_PREFIX + draftKey(INSPECTION_ID);

/** The inspection with only its first five questions, so that the offline walk is short. */
function firstFiveSections(): Row[] {
  return (rawRunnerInspection().sections as Row[]).map((section) => ({
    ...section,
    questions: (section.questions as Row[]).filter((question) => Number(question.id) <= 105),
  }));
}
const next = async (): Promise<void> => {
  await fireEvent.press(await screen.findByRole('button', { name: 'Next' }));
};

/** The camera of the phone comes back with a picture (the picker shrinks it to the mock file). */
async function takePhoto(): Promise<void> {
  const camera = jest.mocked(ImagePicker.launchCameraAsync);
  camera.mockResolvedValueOnce({
    canceled: false,
    assets: [{ uri: 'file:///cache/camera.jpg', width: 4000, height: 3000, fileName: 'camera.jpg', type: 'image', mimeType: 'image/jpeg', size: 1000 }],
  } as unknown as Awaited<ReturnType<typeof ImagePicker.launchCameraAsync>>);
  await fireEvent.press(screen.getByTestId('audit-question-evidence-area-add'));
  await fireEvent.press(await screen.findByRole('button', { name: 'Take a photo' }));
}

/** Answers the first question with Yes and goes to the second (the auto-fail question). */
async function reachAutoFail(): Promise<void> {
  await fireEvent.press(await screen.findByRole('radio', { name: 'Yes' }));
  await next();
  await screen.findByText('Is the rail fixed?');
}

describe('who may open the runner', () => {
  it('opens the report when the server says the inspection may no longer be changed, and makes no draft', async () => {
    const { app, server } = await openRunner({ editable: false });
    await waitFor(() => expect(app.router?.replace).toHaveBeenLastCalledWith(REPORT));
    expect(server.requests('GET /audit/inspections/:id/access')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(await kv.get(storedDraft())).toBeNull();
  });

  it('offline, opens the report on the answer kept from an earlier ask, without asking again', async () => {
    const { app, server } = await openRunner({
      offline: true,
      beforeShow: (app) => {
        app.client.setQueryData(accessKey(INSPECTION_ID), { data: { editable: false } });
      },
    });
    await waitFor(() => expect(app.router?.replace).toHaveBeenLastCalledWith(REPORT));
    expect(server.requests('GET /audit/inspections/:id/access')).toHaveLength(0);
  });

  it('offline with nothing kept, opens the runner: the server\'s lock on the first save is the safety net', async () => {
    const { server } = await openRunner({ offline: true });
    expect(await screen.findByRole('button', { name: 'Next' })).toBeTruthy();
    expect(await screen.findByText('Are the steps clean?')).toBeTruthy();
    expect(server.requests('GET /audit/inspections/:id/access')).toHaveLength(0);
  });

  it('offline with an inspection this phone never opened, says so with Try again instead of a skeleton that never ends', async () => {
    await openRunner({ offline: true, nothingKept: true });
    expect(await screen.findByText(OFFLINE_NOT_KEPT_MESSAGE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('opens the runner for a completed inspection the server still allows: the 120 minutes are the server\'s decision', async () => {
    await openRunner({ editable: true, over: { status: 'completed', score: '92.50' } });
    expect(await screen.findByRole('button', { name: 'Next' })).toBeTruthy();
  });

  it('says the inspection is gone when the access check answers 404', async () => {
    await openRunner({ access: () => apiError('not_found', "We couldn't find that.", 404) });
    expect(await screen.findByText('This inspection no longer exists')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });
});

describe('one inspection, answered offline', () => {
  it('keeps five answers and one photo on the phone, then sends one batch, one upload and the Complete, in that order', async () => {
    const { app, server, order, forms } = await openRunner({ offline: true, over: { sections: firstFiveSections() } });
    expect(await screen.findByText('Question 1 of 5')).toBeTruthy();
    // An answer is kept on the phone, not sent: the saved line says so (the global banner is not drawn on a pushed screen).
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    expect(await screen.findByText(SAVED_OFFLINE_WORD)).toBeTruthy();

    // 1 and 2: a tile each.
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    await next();
    await screen.findByText('Is the rail fixed?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    await next();
    // 3: text.
    await fireEvent.changeText(await screen.findByTestId('audit-question-text'), 'Test Door 2');
    await next();
    // 4: a number.
    await fireEvent.changeText(await screen.findByTestId('audit-question-number'), '4');
    await next();
    // 5: a checkbox, and a photo taken with the camera.
    await screen.findByText('Items present');
    await fireEvent.press(screen.getByTestId('audit-question-check-1'));
    await fireEvent.press(screen.getByTestId('audit-question-add-photo'));
    await takePhoto();
    // Shown at once from the local file, with a mark that says it is waiting (the camera: the flash and the medium haptic).
    await screen.findByTestId('audit-question-evidence-area-photo');
    expect(screen.getByText('Waiting for a connection')).toBeTruthy();
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium);

    // Nothing went out while the phone was offline, and nothing is duplicated in the queue.
    expect(server.requests('POST /audit/write/save_answers')).toHaveLength(0);
    await next();
    await screen.findByText('Ready to complete?');
    let queued = await app.outbox().list({ module: 'audit' });
    expect(queued.map((entry) => entry.kind).sort()).toEqual(['answers.save', 'photo.upload']);

    // Complete: behind the batch, and it says what happens while the phone is offline.
    await fireEvent.press(screen.getByRole('button', { name: 'Complete inspection' }));
    await screen.findByText('Complete this inspection?');
    await fireEvent.press(screen.getByRole('button', { name: 'Complete' }));
    // Said on the finish step before, and in a toast after, the tap.
    expect(await screen.findByTestId('audit-runner-finish-offline')).toBeTruthy();
    expect((await screen.findAllByText(COMPLETING_OFFLINE_MESSAGE)).length).toBeGreaterThanOrEqual(2);
    await waitFor(() => expect(app.router?.replace).toHaveBeenLastCalledWith(REPORT));

    queued = await app.outbox().list({ module: 'audit' });
    expect(queued.map((entry) => entry.kind).sort()).toEqual(['answers.save', 'inspection.complete', 'photo.upload']);
    const batch = queued.find((entry) => entry.kind === 'answers.save');
    const complete = queued.find((entry) => entry.kind === 'inspection.complete');
    expect(complete?.dependsOn).toBe(batch?.id);

    // Back online: one request with the five answers, one upload, then the Complete.
    await app.setOnline(true);
    await waitFor(() => expect(order).toEqual(['save_answers', 'upload', 'complete_inspection']), { timeout: 8000 });

    const batches = server.applied('POST /audit/write/save_answers');
    expect(batches).toHaveLength(1);
    const answers = (batches[0]?.body as { answers: { question_id: number; answer_value: string }[] }).answers;
    expect(answers.map((answer) => answer.question_id)).toEqual([101, 102, 103, 104, 105]);
    expect(answers.map((answer) => answer.answer_value)).toEqual(['Yes', 'Yes', 'Test Door 2', '4', '1']);
    expect(batches[0]?.body).toMatchObject({ inspection_id: INSPECTION_ID, mode: 'answers' });

    const uploads = server.applied('POST /audit/upload');
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.idempotencyKey).toBeTruthy();
    // Multipart: the file, and the text fields the website's upload reads.
    const form = forms[0];
    expect(form).toBeTruthy();
    if (form) {
      expect([...form.keys()].sort()).toEqual(['file', 'inspection_id', 'question_id', 'type']);
      expect(form.get('type')).toBe('inspection_photo');
      expect(form.get('inspection_id')).toBe(String(INSPECTION_ID));
      expect(form.get('question_id')).toBe('105');
    }
    expect(server.applied('POST /audit/write/complete_inspection')).toHaveLength(1);
    expect(server.applied('POST /audit/write/complete_inspection')[0]?.body).toEqual({ inspection_id: INSPECTION_ID });
  });

  it('keeps one waiting batch per inspection while the answers change, online or off', async () => {
    const { app } = await openRunner({ offline: true });
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    // 700 ms after the answer, with no Next pressed, the first batch is waiting.
    await waitFor(async () => expect((await app.outbox().list({ module: 'audit' })).length).toBe(1), { timeout: 4000 });
    await next();
    await screen.findByText('Is the rail fixed?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    await next();
    await screen.findByText('Which door is this?');
    await fireEvent.changeText(screen.getByTestId('audit-question-text'), 'Test Door 2');
    await next();
    await screen.findByText('Fridge temperature');
    await fireEvent.changeText(screen.getByTestId('audit-question-number'), '4');
    await next();
    await screen.findByText('Items present');
    const queued = await app.outbox().list({ module: 'audit' });
    expect(queued.filter((entry) => entry.kind === 'answers.save')).toHaveLength(1);
    expect((queued[0]?.body as { answers: unknown[] }).answers).toHaveLength(4);
    expect(queued.filter((entry) => entry.kind === 'inspection.complete')).toHaveLength(0);
  });

  it('fills a yes/no question from the template default and sends that batch once, with mode defaults', async () => {
    const row = rawRunnerInspection();
    const sections = (row.sections as Row[]).map((section) => ({
      ...section,
      questions: (section.questions as Row[]).map((question) =>
        question.id === 101 ? { ...question, options_json: { default_answer: 'Yes', scores: { Yes: 1 } } } : question,
      ),
    }));
    const { server } = await openRunner({ over: { sections } });
    await screen.findByText('Are the steps clean?');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Yes' }).props.accessibilityState).toMatchObject({ checked: true }));
    // The required question is already answered: Next moves on, and nothing is asked of the person.
    await next();
    await screen.findByText('Is the rail fixed?');
    await waitFor(() => expect(server.applied('POST /audit/write/save_answers').length).toBeGreaterThan(0));
    const batches = server.applied('POST /audit/write/save_answers');
    expect(batches[0]?.body).toMatchObject({ inspection_id: INSPECTION_ID, mode: 'defaults' });
    const answers = (batches[0]?.body as { answers: { question_id: number; answer_value: string; score: number; is_flagged: number }[] }).answers;
    expect(answers.find((answer) => answer.question_id === 101)).toMatchObject({ answer_value: 'Yes', score: 1, is_flagged: 0 });
    expect(batches.filter((batch) => (batch.body as { mode?: string }).mode === 'defaults')).toHaveLength(1);
  });

  it('keeps one save_answers when a photo is queued between two answers', async () => {
    const { app, server } = await openRunner({ offline: true, over: { sections: firstFiveSections() } });
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    await waitFor(async () => expect((await app.outbox().list({ module: 'audit' })).filter((entry) => entry.kind === 'answers.save')).toHaveLength(1), { timeout: 4000 });
    await fireEvent.press(screen.getByTestId('audit-question-add-photo'));
    await takePhoto();
    await waitFor(async () => {
      const kinds = (await app.outbox().list({ module: 'audit' })).map((entry) => entry.kind).sort();
      expect(kinds).toEqual(['answers.save', 'photo.upload']);
    });
    await next();
    await screen.findByText('Is the rail fixed?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    await next();
    await waitFor(async () => {
      const batches = (await app.outbox().list({ module: 'audit' })).filter((entry) => entry.kind === 'answers.save');
      expect(batches).toHaveLength(1);
      const answers = (batches[0]?.body as { answers: { question_id: number }[] }).answers;
      expect(answers.map((answer) => answer.question_id).sort()).toEqual([101, 102]);
    });
    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /audit/write/save_answers')).toHaveLength(1), { timeout: 8000 });
    const sent = (server.applied('POST /audit/write/save_answers')[0]?.body as { answers: { question_id: number; answer_value: string }[] }).answers;
    expect(sent.map((answer) => answer.question_id).sort()).toEqual([101, 102]);
    expect(sent.every((answer) => answer.answer_value === 'Yes')).toBe(true);
  });
});

describe('what stops Next', () => {
  it('is a required question that was not answered', async () => {
    await openRunner();
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText(REQUIRED_MESSAGE)).toBeTruthy();
    expect(screen.getByTestId('audit-question-error')).toBeTruthy();
    expect(screen.getByText('Are the steps clean?')).toBeTruthy();
  });

  it('is a No without a photo or a note: a readable sentence next to the tiles and the error haptic', async () => {
    await openRunner();
    await reachAutoFail();
    await fireEvent.press(screen.getByRole('radio', { name: 'No' }));
    // An answer the template marks as needing evidence opens the photo and note area by itself.
    expect(await screen.findByTestId('audit-question-evidence-area-add')).toBeTruthy();
    jest.mocked(Haptics.notificationAsync).mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText(EVIDENCE_MESSAGE)).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(screen.queryByTestId('audit-question-evidence-flash')).toBeNull();
    expect(screen.getByText('Is the rail fixed?')).toBeTruthy();
    // A note is evidence too: Next goes on.
    await fireEvent.changeText(screen.getByTestId('audit-question-evidence-area-note'), 'Rail is loose');
    await next();
    await screen.findByText('Which door is this?');
  });

  it('under Reduce Motion, is shown with a flash of colour instead of the shake', async () => {
    // The phone's setting, as the theme and Reanimated each read it.
    const setting = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    setSystemReduceMotion(true);
    try {
      await openRunner();
      await reachAutoFail();
      await fireEvent.press(screen.getByRole('radio', { name: 'No' }));
      expect(await screen.findByTestId('audit-question-evidence-area-add')).toBeTruthy();
      jest.mocked(Haptics.notificationAsync).mockClear();
      await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
      expect(await screen.findByText(EVIDENCE_MESSAGE)).toBeTruthy();
      expect(await screen.findByTestId('audit-question-evidence-flash')).toBeTruthy();
      expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
      // It still stops here: the photo and note area is marked as the place to act.
      expect(screen.getByText('Is the rail fixed?')).toBeTruthy();
    } finally {
      setSystemReduceMotion(false);
      // Left as the kit's tests leave it (a restore would strip the preset's own answer).
      setting.mockResolvedValue(false);
    }
  });
});

describe('the refusals the core keeps', () => {
  it('inspection_locked turns the runner read-only and offers the report; from then on the route opens the report', async () => {
    // The website refuses the save, and then answers "no longer editable" to the access check, as it would for a locked inspection.
    let editable = true;
    const sentence = 'This inspection is completed and can no longer be changed.';
    const { app } = await openRunner({
      over: { status: 'completed', score: '90.00' },
      access: () => ok({ editable }),
      overrides: {
        'write:save_answers': () => {
          editable = false;
          return conflict('inspection_locked', sentence);
        },
      },
    });
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    expect(await screen.findByText('This inspection is read-only')).toBeTruthy();
    expect(await screen.findByText(sentence)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'No' })).toBeDisabled());
    await fireEvent.press(screen.getByRole('button', { name: 'Open report' }));
    expect(app.router?.push).toHaveBeenLastCalledWith(REPORT);
    // The answer is kept next to the inspection, so the route opens the report from now on, online or off.
    await waitFor(() => expect(app.client.getQueryData(accessKey(INSPECTION_ID))).toMatchObject({ data: { editable: false } }));
  });

  it('inspection_missing closes the runner with the server\'s sentence and drops the draft', async () => {
    const { app } = await openRunner({
      overrides: { 'write:save_answers': () => apiError('not_found', 'Inspection not found. It may have been deleted.', 404, { reason: 'inspection_missing' }) },
    });
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByRole('radio', { name: 'Yes' }));
    expect(await screen.findByText('Inspection not found. It may have been deleted.')).toBeTruthy();
    await waitFor(async () => expect(await kv.get(storedDraft())).toBeNull());
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalled());
    expect(app.client.getQueryData(inspectionKey(INSPECTION_ID))).toBeUndefined();
  });
});

describe('the walk', () => {
  it('names the question and the count, and keeps Previous off on the first one', async () => {
    await openRunner();
    // Seventeen rows in the template: fourteen to answer, a header, an instruction, and one hidden by its logic.
    expect(QUESTIONS.length).toBe(17);
    expect(await screen.findByText('Question 1 of 14')).toBeTruthy();
    expect(screen.getByTestId('audit-runner-progress-bar')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByText('Not answered yet')).toBeTruthy();
  });

  it('lists the sections with how far each is, and jumps to one', async () => {
    await openRunner();
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByTestId('audit-runner-sections'));
    const room = await screen.findByTestId('audit-sections-row-11');
    // Eleven questions of the room can be answered; the twelfth is hidden by its logic until the steps are answered No.
    expect(room.props.accessibilityLabel).toBe('Room, 0 of 11 answered');
    await fireEvent.press(room);
    await screen.findByText('Fridge temperature');
  });

  it('has a control for every question type the website\'s runner renders', async () => {
    await openRunner();
    await screen.findByText('Are the steps clean?');
    await fireEvent.press(screen.getByTestId('audit-runner-sections'));
    await fireEvent.press(await screen.findByTestId('audit-sections-row-11'));

    // number
    expect(await screen.findByTestId('audit-question-number')).toBeTruthy();
    await next();
    // checkbox: the option names as check rows
    await screen.findByText('Kettle');
    expect(screen.getByTestId('audit-question-check-2')).toBeTruthy();
    await next();
    // dropdown: tiles with their own icons; the template flags "Poor", which opens the evidence area
    await screen.findByText('Condition of the sofa');
    await fireEvent.press(screen.getByRole('radio', { name: 'Poor' }));
    expect(await screen.findByTestId('audit-question-evidence-area-add')).toBeTruthy();
    // "Good" needs no evidence: Next goes on.
    await fireEvent.press(screen.getByRole('radio', { name: 'Good' }));
    await next();
    await screen.findByText('Service date');
    expect(screen.getByTestId('audit-question-date')).toBeTruthy();
    await next();
    await screen.findByText('Checked at');
    expect(screen.getByTestId('audit-question-date')).toBeTruthy();
    expect(screen.getByTestId('audit-question-time')).toBeTruthy();
    await next();
    await screen.findByText('Cleanliness, 0 to 5');
    expect(screen.getByTestId('audit-question-slider')).toBeTruthy();
    await next();
    // photo: the photo area is the answer, and a required photo question stops Next until there is one
    await screen.findByText('Take a photo of the minibar');
    expect(screen.getByTestId('audit-question-evidence-area-add')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText(REQUIRED_MESSAGE)).toBeTruthy();
    await takePhoto();
    await screen.findByTestId('audit-question-evidence-area-photo');
    await next();
    await screen.findByText('Sign for the room');
    expect(screen.getByTestId('audit-question-sign')).toBeTruthy();
    await next();
    await screen.findByText('Snags found');
    expect(screen.getByTestId('audit-question-list-item-1-text')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-question-list-add'));
    expect(screen.getByTestId('audit-question-list-item-2-text')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('audit-question-list-item-1-text'), 'Test snag');
    await next();
    await screen.findByText('Each snag, with a choice');
    await fireEvent.press(screen.getByTestId('audit-question-list-add'));
    await screen.findByTestId('audit-question-list-item-1-tiles-fixed');
    await next();
    await screen.findByText('Timed checks');
    await screen.findByTestId('audit-question-list-item-1-check-0');
    await fireEvent.press(screen.getByTestId('audit-question-list-item-1-check-0'));
    expect(screen.getByText(/Date & time \d{2}\/\d{2}\/\d{4} \d{4}hrs/)).toBeTruthy();
    await next();
    // the section header and the instruction are steps of their own
    await screen.findByText('Balcony');
    await next();
    await screen.findByText('Check the lock last.');
    await next();
    // question 117 is hidden by its logic (question 101 was not answered No): the walk ends.
    await screen.findByText('Ready to complete?');
    expect(screen.queryByText('Was the step repaired?')).toBeNull();
  });
});

describe('signing, marking up a photo and deleting one: online only', () => {
  /** The inspection with one question only, in the Room section. */
  const only = (id: number, extra: Record<string, unknown> = {}): Row[] => {
    const question = QUESTIONS.find((item) => item.id === id);
    if (!question) throw new Error('no such question');
    return [{ id: 11, template_id: 1, name: 'Room', sort_order: 1, repeat_enabled: 0, questions: [{ ...unanswered(question), ...extra }] }];
  };
  const MINIBAR_PHOTO = { id: 50, answer_id: null, inspection_id: INSPECTION_ID, question_id: 110, file_path: 'https://portal.example.test/audit/photos/minibar.jpg', caption: null };

  it('says why a signature cannot be taken offline, and opens nothing', async () => {
    const { server } = await openRunner({ offline: true, over: { sections: only(111) } });
    await screen.findByText('Sign for the room');
    await fireEvent.press(screen.getByTestId('audit-question-sign'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(SIGNATURE_OFFLINE_MESSAGE));
    expect(screen.queryByTestId('audit-signature-save')).toBeNull();
    expect(server.requests('POST /audit/write/save_signature')).toHaveLength(0);
  });

  it('does not send a signature that was not drawn', async () => {
    const { server } = await openRunner({ over: { sections: only(111) } });
    await screen.findByText('Sign for the room');
    await fireEvent.press(screen.getByTestId('audit-question-sign'));
    await fireEvent.press(await screen.findByTestId('audit-signature-save'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(SIGNATURE_EMPTY_MESSAGE));
    expect(server.requests('POST /audit/write/save_signature')).toHaveLength(0);
  });

  it('says why a photo cannot be marked up offline, and opens nothing', async () => {
    await openRunner({ offline: true, over: { sections: only(110, { photos: [MINIBAR_PHOTO] }) } });
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-photo-open'));
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-viewer-annotate'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(ANNOTATE_OFFLINE_MESSAGE));
    expect(screen.queryByTestId('audit-annotator-save')).toBeNull();
  });

  it('does not send a mark-up with no line on it', async () => {
    const { server } = await openRunner({ over: { sections: only(110, { photos: [MINIBAR_PHOTO] }) } });
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-photo-open'));
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-viewer-annotate'));
    await fireEvent.press(await screen.findByTestId('audit-annotator-save'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(ANNOTATE_EMPTY_MESSAGE));
    expect(server.requests('POST /audit/write/save_annotated_photo')).toHaveLength(0);
  });

  it('does not ask to delete a photo the server holds while offline: it says why first', async () => {
    await openRunner({ offline: true, over: { sections: only(110, { photos: [MINIBAR_PHOTO] }) } });
    await fireEvent.press(await screen.findByTestId('audit-question-evidence-area-photo-remove'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(DELETE_PHOTO_OFFLINE_MESSAGE));
    expect(screen.queryByText('Delete this photo?')).toBeNull();
  });
});
