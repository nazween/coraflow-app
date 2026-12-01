// An upload must not go through the global fetch: on the phone that is expo/fetch (Expo SDK 57), which refuses a
// `{uri, name, type}` FormData part before anything is sent. It goes through React Native's own fetch (whatwg-fetch).
import { fetch as rnFetch } from 'whatwg-fetch';
import { resetApiConfig } from '../config';
import { api, configureApi } from '../index';

// Hoisted above the imports by jest.
jest.mock('whatwg-fetch', () => ({ fetch: jest.fn() }));

const rn = rnFetch as unknown as jest.Mock;

function answer(status: number, body: unknown): Response {
  return { status, headers: { get: () => null }, text: async () => JSON.stringify(body) } as unknown as Response;
}

describe('which fetch an upload uses', () => {
  const realFetch = globalThis.fetch;
  let globalFetch: jest.Mock;

  beforeEach(() => {
    resetApiConfig();
    // No injected fetch: the client picks the fetch itself, as on the phone.
    configureApi({ baseUrl: 'https://portal.test/api/v1', appVersion: '3.0.0', buildNumber: '212', platform: 'ios', getToken: () => 't' });
    rn.mockReset();
    globalFetch = jest.fn();
    globalThis.fetch = globalFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    resetApiConfig();
  });

  it('sends a multipart upload with React Native fetch, never the global one', async () => {
    rn.mockResolvedValue(answer(201, { data: { url: 'u', photo_id: 1 } }));
    const form = new FormData();
    form.append('file', { uri: 'file:///cache/ImageManipulator/a.jpg', name: 'a.jpg', type: 'image/jpeg' } as unknown as Blob);
    form.append('type', 'inspection_photo');

    const { data } = await api.upload<{ url: string }>('/audit/upload', form, { idempotencyKey: 'k1' });

    expect(data).toEqual({ url: 'u', photo_id: 1 });
    expect(globalFetch).not.toHaveBeenCalled();
    expect(rn).toHaveBeenCalledTimes(1);
    const [url, init] = rn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://portal.test/api/v1/audit/upload');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(form);
    expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('k1');
  });

  it('sends a PATCH upload as POST with the override, also with React Native fetch', async () => {
    rn.mockResolvedValue(answer(200, { data: { ok: true } }));
    const form = new FormData();
    form.append('avatar', { uri: 'file:///cache/ImageManipulator/b.jpg', name: 'b.jpg', type: 'image/jpeg' } as unknown as Blob);

    await api.upload('/me/profile', form, { method: 'PATCH' });

    expect(globalFetch).not.toHaveBeenCalled();
    const [, init] = rn.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-HTTP-Method-Override']).toBe('PATCH');
  });

  it('keeps every other request on the global fetch', async () => {
    globalFetch.mockResolvedValue(answer(200, { data: { id: 1 } }));

    await api.get('/me');
    await api.post('/notifications/read-all', { all: true });

    expect(globalFetch).toHaveBeenCalledTimes(2);
    expect(rn).not.toHaveBeenCalled();
  });
});
