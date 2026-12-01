/**
 * The strip of a form's photos (`useWorkPhotos`): once a photo is sent, the strip shows the server's copy of it. That copy is a file on
 * the portal, which serves files to signed-in people only, so the strip hands the kit's PhotoStrip the absolute address and the person's
 * headers; while the photo is still the file on the phone it is left as it is.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { env } from '@/env';
import { configureApi } from '@/lib/api';
import type { PickedImage } from '@/lib/files';

import { uploadWorkPhoto } from '../api';
import { useWorkPhotos } from '../photos';

jest.mock('@/lib/files', () => {
  const actual = jest.requireActual('@/lib/files');
  return { ...actual, discardPicked: jest.fn(async () => undefined) };
});

jest.mock('../api', () => {
  const actual = jest.requireActual('../api');
  return { ...actual, uploadWorkPhoto: jest.fn() };
});

const upload = uploadWorkPhoto as jest.MockedFunction<typeof uploadWorkPhoto>;

const IMAGE: PickedImage = { uri: 'file:///cache/ImagePicker/test-1.jpg', name: 'test-1.jpg', type: 'image/jpeg', size: 1000, width: 100, height: 100 };

beforeEach(() => {
  upload.mockReset();
  configureApi({ baseUrl: env.apiBase, getToken: async () => 'token-test', getDeviceId: () => null, appVersion: '3.0.0', buildNumber: '1', platform: 'ios' });
});

describe('useWorkPhotos strip', () => {
  it('shows the photo from the phone as it is while it uploads, then the server copy with the Authorization header', async () => {
    let finish: (value: { url: string; photo_id: number }) => void = () => undefined;
    upload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { result } = await renderHook(() => useWorkPhotos('issue_photo'));

    await act(async () => result.current.add(IMAGE));
    expect(result.current.strip).toEqual([expect.objectContaining({ uri: IMAGE.uri, state: 'uploading' })]);
    expect(result.current.strip[0]).not.toHaveProperty('headers');

    await act(async () => finish({ url: 'audit/photos/issues/sent-1.jpg', photo_id: 500 }));
    await waitFor(() => expect(result.current.strip[0]?.headers).toBeDefined());
    expect(result.current.strip[0]).toMatchObject({
      uri: `${env.webBase}/audit/photos/issues/sent-1.jpg`,
      state: 'done',
      headers: expect.objectContaining({ Authorization: 'Bearer token-test' }),
    });
    expect(result.current.ids).toEqual([500]);
  });

  it('keeps the server copy of another host as it is, with no header', async () => {
    upload.mockResolvedValueOnce({ url: 'https://i.ibb.co/abc123/sent-2.jpg', photo_id: 501 });
    const { result } = await renderHook(() => useWorkPhotos('issue_photo'));

    await act(async () => result.current.add(IMAGE));
    await waitFor(() => expect(result.current.strip[0]?.state).toBe('done'));
    expect(result.current.strip[0]?.uri).toBe('https://i.ibb.co/abc123/sent-2.jpg');
    expect(result.current.strip[0]).not.toHaveProperty('headers');
  });
});
