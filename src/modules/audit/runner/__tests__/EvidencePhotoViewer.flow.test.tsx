/**
 * The photos of a question open full screen (owner feedback on build 210: "when clicked on images it doesn't pop up or let me view
 * bigger"). A tap on a photo, the one the server holds and the one still on this phone, opens the shared photo viewer. What the tap
 * used to do, the red marker, is the viewer's "Mark up" button, and only for a photo the server holds.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { env } from '@/env';

import type { Row } from '../../core/testing/portal';
import { INSPECTION_ID, QUESTIONS, unanswered } from '../testing/fixtures';
import { openRunner } from '../testing/open';

const HIDDEN = { includeHiddenElements: true } as const;
const AREA = 'audit-question-evidence-area';
const VIEWER = `${AREA}-viewer`;

function only(id: number, extra: Row = {}): Row[] {
  const question = QUESTIONS.find((item) => item.id === id);
  if (!question) throw new Error('no such question');
  return [{ id: 11, template_id: 1, name: 'Room', sort_order: 1, repeat_enabled: 0, questions: [{ ...unanswered(question), ...extra }] }];
}

const photo = (id: number, filePath: string): Row => ({ id, answer_id: null, inspection_id: INSPECTION_ID, question_id: 110, file_path: filePath, caption: null });

describe('a photo of a question, pressed', () => {
  it('opens the viewer on that photo, loaded with the bearer, and not the red marker', async () => {
    const { app } = await openRunner({ over: { sections: only(110, { photos: [photo(50, 'audit/photos/inspections/minibar.jpg')] }) } });
    await fireEvent.press(await screen.findByTestId(`${AREA}-photo-open`));

    expect(await screen.findByTestId(VIEWER)).toBeTruthy();
    expect(screen.queryByTestId('audit-annotator-save')).toBeNull();
    expect((await screen.findByTestId(`${VIEWER}-image-0`, HIDDEN)).props.source).toEqual({
      uri: `${env.webBase}/audit/photos/inspections/minibar.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
  });

  it('is an image button that says it opens full screen', async () => {
    await openRunner({ over: { sections: only(110, { photos: [photo(50, 'audit/photos/inspections/a.jpg'), photo(51, 'audit/photos/inspections/b.jpg')] }) } });
    await screen.findByTestId(`${AREA}-photos`);
    expect(await screen.findByRole('imagebutton', { name: 'Photo 1 of 2, opens full screen' })).toBeTruthy();
    expect(screen.getByRole('imagebutton', { name: 'Photo 2 of 2, opens full screen' })).toBeTruthy();
  });

  it('opens at the photo that was pressed, and pages between the photos of the question', async () => {
    await openRunner({ over: { sections: only(110, { photos: [photo(50, 'audit/photos/inspections/a.jpg'), photo(51, 'audit/photos/inspections/b.jpg')] }) } });
    await screen.findByTestId(`${AREA}-photos`);
    const tiles = await screen.findAllByTestId(`${AREA}-photo-open`);
    await fireEvent.press(tiles[1]);

    expect(screen.getByTestId(`${VIEWER}-count`, HIDDEN).props.children).toBe('2 of 2');
    expect(screen.getByTestId(`${VIEWER}-stage`).props.accessibilityValue).toEqual({ text: 'Photo 2 of 2' });
    await fireEvent(screen.getByTestId(`${VIEWER}-stage`), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(screen.getByTestId(`${VIEWER}-count`, HIDDEN).props.children).toBe('1 of 2');
  });

  it('closes with its button and leaves the question as it was', async () => {
    await openRunner({ over: { sections: only(110, { photos: [photo(50, 'audit/photos/inspections/a.jpg')] }) } });
    await fireEvent.press(await screen.findByTestId(`${AREA}-photo-open`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Close photo' }));
    await waitFor(() => expect(screen.queryByTestId(VIEWER)).toBeNull(), { timeout: 3000 });
    expect(screen.getByTestId(`${AREA}-photo-open`)).toBeTruthy();
    expect(screen.queryByTestId('audit-annotator-save')).toBeNull();
  });

  it('Mark up closes the viewer and opens the red marker over the same photo', async () => {
    const { app } = await openRunner({ over: { sections: only(110, { photos: [photo(50, '/audit/photos/inspections/minibar.jpg')] }) } });
    await fireEvent.press(await screen.findByTestId(`${AREA}-photo-open`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark up' }));

    const image = await screen.findByTestId('audit-annotator-photo', HIDDEN);
    expect(image.props.source).toEqual({
      uri: `${env.webBase}/audit/photos/inspections/minibar.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
    await waitFor(() => expect(screen.queryByTestId(VIEWER)).toBeNull(), { timeout: 3000 });
  });
});

describe('a photo that is still on this phone, pressed', () => {
  it('opens full screen from its file, with no Mark up (the server does not hold it yet)', async () => {
    const { server } = await openRunner({ offline: true, over: { sections: only(110) } });
    const ImagePicker = jest.requireMock<typeof import('expo-image-picker')>('expo-image-picker');
    jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/camera.jpg', width: 4000, height: 3000, fileName: 'camera.jpg', type: 'image', mimeType: 'image/jpeg', size: 1000 }],
    } as unknown as Awaited<ReturnType<typeof ImagePicker.launchCameraAsync>>);
    await screen.findByText('Take a photo of the minibar');
    await fireEvent.press(screen.getByTestId(`${AREA}-add`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Take a photo' }));

    await fireEvent.press(await screen.findByTestId(`${AREA}-photo-open`));
    expect(await screen.findByTestId(VIEWER)).toBeTruthy();
    expect(String((await screen.findByTestId(`${VIEWER}-image-0`, HIDDEN)).props.source.uri)).toMatch(/^file:/);
    expect(screen.queryByRole('button', { name: 'Mark up' })).toBeNull();
    expect(server.requests('POST /audit/write/upload_inspection_photo')).toHaveLength(0);
  });
});
