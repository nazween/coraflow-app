import React from 'react';
import { View } from 'react-native';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react-native';

import { env } from '@/env';

import { resetApiConfig } from '../config';
import {
  PortalImage,
  configureApi,
  portalImageSource,
  portalImageSourceWith,
  portalImageTarget,
  usePortalImageSource,
  usePortalImageSources,
} from '../index';

/** The portal's own address in this build, so the tests follow the build's configuration. */
const WEB = env.webBase;
const HOST = WEB.replace(/^https?:\/\//, '');

let token: string | null = 'token-A';
const getToken = jest.fn(async () => token);

beforeEach(() => {
  token = 'token-A';
  getToken.mockClear();
  resetApiConfig();
  configureApi({
    baseUrl: env.apiBase,
    getToken,
    getDeviceId: () => 'device-label-1',
    appVersion: '3.0.0',
    buildNumber: '212',
    platform: 'ios',
  });
});

afterAll(() => resetApiConfig());

/** Makes the next read of the token wait until the test lets it go, so the moment before the headers are known can be seen. */
function holdToken(): { release: (value: string | null) => void } {
  let release: (value: string | null) => void = () => undefined;
  getToken.mockImplementationOnce(
    () =>
      new Promise<string | null>((resolve) => {
        release = resolve;
      }),
  );
  return { release: (value) => release(value) };
}

describe('portalImageSource', () => {
  it.each([
    ['a relative path', 'audit/photos/inspections/x.jpg', `${WEB}/audit/photos/inspections/x.jpg`],
    ['a path with a leading slash', '/uploads/avatars/a.png', `${WEB}/uploads/avatars/a.png`],
    ['a storage path', '/storage/notices/n.jpg', `${WEB}/storage/notices/n.jpg`],
    ['a path with a space in it', 'uploads/my photo.jpg', `${WEB}/uploads/my%20photo.jpg`],
    ['a path with a query', 'audit/photos/x.jpg?v=2', `${WEB}/audit/photos/x.jpg?v=2`],
    ['an absolute address on the portal', `${WEB}/audit/photos/x.jpg`, `${WEB}/audit/photos/x.jpg`],
    ['an absolute address with the host in capitals', `https://${HOST.toUpperCase()}/a.jpg`, `https://${HOST.toUpperCase()}/a.jpg`],
    ['an address without a scheme', `//${HOST}/uploads/a.png`, `https://${HOST}/uploads/a.png`],
    ['an API address', `${env.apiBase}/attendance-sheets/1/signature/staff`, `${env.apiBase}/attendance-sheets/1/signature/staff`],
  ])('sends the bearer for %s', async (_name, input, uri) => {
    const source = await portalImageSource(input);
    expect(source?.uri).toBe(uri);
    expect(source?.headers?.Authorization).toBe('Bearer token-A');
  });

  it('carries the identity headers of authHeaders with the bearer', async () => {
    const source = await portalImageSource('audit/photos/x.jpg');
    expect(source?.headers).toMatchObject({
      Authorization: 'Bearer token-A',
      'User-Agent': 'CoraFlow/3.0.0 (ios; build 212) CoraFlowSignin/3',
      'X-App-Version': '3.0.0',
      'X-Device-Id': 'device-label-1',
    });
  });

  it.each([
    ['an Instagram CDN picture', 'https://scontent.cdninstagram.example.test/v/t51/photo.jpg'],
    ['an ibb.co picture', 'https://i.ibb.co/abc123/photo.jpg'],
    ['a Google avatar', 'https://lh3.googleusercontent.com/a/photo=s96-c'],
    ['a host that only starts with the portal host', `https://${HOST}.evil.example.test/uploads/a.jpg`],
    ['a host hidden behind a user name', `https://${HOST}@evil.example.test/uploads/a.jpg`],
    ['a host that ends with the portal host', `https://evil-${HOST}/uploads/a.jpg`],
    ['a backslash trick', `https://${HOST}\\@evil.example.test/uploads/a.jpg`],
    ['the portal host over plain http', `http://${HOST}/uploads/a.jpg`],
    ['the portal host on another port', `https://${HOST}:8443/uploads/a.jpg`],
    ['the portal address inside another address', `https://evil.example.test/?next=${WEB}/uploads/a.jpg`],
  ])('sends no header, and reads no token, for %s', async (_name, input) => {
    const source = await portalImageSource(input);
    expect(source).toEqual({ uri: input });
    expect(source).not.toHaveProperty('headers');
    expect(getToken).not.toHaveBeenCalled();
  });

  it.each([
    ['a local file', 'file:///data/user/0/cache/photo.jpg'],
    ['a content address', 'content://media/external/images/1'],
    ['a data address', 'data:image/png;base64,iVBORw0KGgo='],
    ['a photo library address', 'ph://ABC-123'],
  ])('loads %s as it is, with no header', async (_name, input) => {
    expect(await portalImageSource(input)).toEqual({ uri: input });
    expect(getToken).not.toHaveBeenCalled();
  });

  it('keeps an address on the portal as it is, and does not add the base twice', async () => {
    const source = await portalImageSource(`${WEB}/audit/photos/x.jpg`);
    expect(source?.uri).toBe(`${WEB}/audit/photos/x.jpg`);
  });

  it.each([[null], [undefined], [''], ['   ']])('is null for %p', async (input) => {
    expect(await portalImageSource(input)).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
  });

  it('reads the token at the moment of the call, so a refreshed token is the one sent', async () => {
    expect((await portalImageSource('uploads/a.jpg'))?.headers?.Authorization).toBe('Bearer token-A');
    token = 'token-B';
    expect((await portalImageSource('uploads/a.jpg'))?.headers?.Authorization).toBe('Bearer token-B');
  });

  it('gives a picture on the portal no Authorization when signed out, and does not throw', async () => {
    token = null;
    const source = await portalImageSource('uploads/a.jpg');
    expect(source?.uri).toBe(`${WEB}/uploads/a.jpg`);
    expect(source?.headers).toBeDefined();
    expect(source?.headers).not.toHaveProperty('Authorization');
  });

  it('counts a token getter that fails as signed out', async () => {
    getToken.mockRejectedValueOnce(new Error('store unavailable'));
    const source = await portalImageSource('uploads/a.jpg');
    expect(source?.headers).not.toHaveProperty('Authorization');
  });
});

describe('portalImageTarget', () => {
  it('says whether an address is on the portal, without a token', () => {
    expect(portalImageTarget('audit/photos/x.jpg')).toEqual({ uri: `${WEB}/audit/photos/x.jpg`, portal: true });
    expect(portalImageTarget(`${WEB}/x.jpg`)).toEqual({ uri: `${WEB}/x.jpg`, portal: true });
    expect(portalImageTarget('https://i.ibb.co/x.jpg')).toEqual({ uri: 'https://i.ibb.co/x.jpg', portal: false });
    expect(portalImageTarget('file:///cache/x.jpg')).toEqual({ uri: 'file:///cache/x.jpg', portal: false });
    expect(portalImageTarget('  ')).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
  });

  it('treats the port of an address like the default one as the same host', () => {
    expect(portalImageTarget(`https://${HOST}:443/x.jpg`)?.portal).toBe(true);
  });
});

describe('portalImageSourceWith', () => {
  const headers = { Authorization: 'Bearer token-A' };

  it('adds the given headers to a picture on the portal only', () => {
    expect(portalImageSourceWith('audit/photos/x.jpg', headers)).toEqual({ uri: `${WEB}/audit/photos/x.jpg`, headers });
    expect(portalImageSourceWith('https://i.ibb.co/x.jpg', headers)).toEqual({ uri: 'https://i.ibb.co/x.jpg' });
  });

  it('is null for a portal picture while the headers are not known, and still has a source for any other', () => {
    expect(portalImageSourceWith('audit/photos/x.jpg', null)).toBeNull();
    expect(portalImageSourceWith('https://i.ibb.co/x.jpg', null)).toEqual({ uri: 'https://i.ibb.co/x.jpg' });
    expect(portalImageSourceWith(null, headers)).toBeNull();
  });
});

describe('usePortalImageSource', () => {
  it('has no source for a portal picture while the token is read, then {uri, headers}', async () => {
    const held = holdToken();
    const { result } = await renderHook(() => usePortalImageSource('audit/photos/x.jpg'));
    expect(result.current).toBeNull();

    await act(async () => held.release('token-A'));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.uri).toBe(`${WEB}/audit/photos/x.jpg`);
    expect(result.current?.headers?.Authorization).toBe('Bearer token-A');
  });

  it('has the source of another host or a local file at once, and reads no token for it', async () => {
    const other = await renderHook(() => usePortalImageSource('https://i.ibb.co/x.jpg'));
    expect(other.result.current).toEqual({ uri: 'https://i.ibb.co/x.jpg' });
    const local = await renderHook(() => usePortalImageSource('file:///cache/x.jpg'));
    expect(local.result.current).toEqual({ uri: 'file:///cache/x.jpg' });
    const none = await renderHook(() => usePortalImageSource(null));
    expect(none.result.current).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
  });

  it('follows the address: a new picture on the portal keeps the headers, a picture elsewhere sheds them', async () => {
    const { result, rerender } = await renderHook(({ uri }: { uri: string }) => usePortalImageSource(uri), {
      initialProps: { uri: 'audit/photos/a.jpg' },
    });
    await waitFor(() => expect(result.current?.headers).toBeDefined());

    await rerender({ uri: 'audit/photos/b.jpg' });
    expect(result.current?.uri).toBe(`${WEB}/audit/photos/b.jpg`);
    expect(result.current?.headers?.Authorization).toBe('Bearer token-A');

    await rerender({ uri: 'https://i.ibb.co/c.jpg' });
    expect(result.current).toEqual({ uri: 'https://i.ibb.co/c.jpg' });
  });
});

describe('usePortalImageSources', () => {
  it('reads the token once for a list and gives each picture its own source in order', async () => {
    const list = ['audit/photos/a.jpg', 'https://i.ibb.co/b.jpg', null, `${WEB}/uploads/c.jpg`];
    const { result } = await renderHook(() => usePortalImageSources(list));
    await waitFor(() => expect(result.current[0]).not.toBeNull());

    expect(result.current[0]?.uri).toBe(`${WEB}/audit/photos/a.jpg`);
    expect(result.current[0]?.headers?.Authorization).toBe('Bearer token-A');
    expect(result.current[1]).toEqual({ uri: 'https://i.ibb.co/b.jpg' });
    expect(result.current[2]).toBeNull();
    expect(result.current[3]?.headers?.Authorization).toBe('Bearer token-A');
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it('reads nothing for a list with no picture on the portal', async () => {
    const { result } = await renderHook(() => usePortalImageSources(['https://i.ibb.co/b.jpg', 'file:///cache/x.jpg']));
    expect(result.current).toEqual([{ uri: 'https://i.ibb.co/b.jpg' }, { uri: 'file:///cache/x.jpg' }]);
    expect(getToken).not.toHaveBeenCalled();
  });
});

describe('PortalImage', () => {
  it('draws an expo-image with the portal address and the bearer, and passes the other props on', async () => {
    await render(<PortalImage uri="audit/photos/inspections/x.jpg" contentFit="cover" testID="pic" />);
    const image = await screen.findByTestId('pic');
    expect(image.props.source.uri).toBe(`${WEB}/audit/photos/inspections/x.jpg`);
    expect(image.props.source.headers.Authorization).toBe('Bearer token-A');
    expect(image.props.contentFit).toBe('cover');
  });

  it('draws what it is given as `pending` while the headers are read, then the picture', async () => {
    const held = holdToken();
    await render(<PortalImage uri="audit/photos/x.jpg" testID="pic" pending={<PendingMark />} />);
    expect(screen.getByTestId('pending')).toBeTruthy();
    expect(screen.queryByTestId('pic')).toBeNull();

    await act(async () => held.release('token-A'));
    await screen.findByTestId('pic');
    expect(screen.queryByTestId('pending')).toBeNull();
  });

  it('sends no header to another host', async () => {
    await render(<PortalImage uri="https://i.ibb.co/x.jpg" testID="pic" />);
    expect(screen.getByTestId('pic').props.source).toEqual({ uri: 'https://i.ibb.co/x.jpg' });
  });

  it('draws nothing, not even `pending`, for no address', async () => {
    await render(<PortalImage uri={null} testID="pic" pending={<PendingMark />} />);
    expect(screen.queryByTestId('pic')).toBeNull();
    expect(screen.queryByTestId('pending')).toBeNull();
  });
});

function PendingMark() {
  return <View testID="pending" />;
}
