import { api, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';

import {
  fetchGuests,
  fetchMyDevice,
  fetchOccupancy,
  fetchPhotoRecords,
  photoSource,
  photoUrl,
  registerDevice,
  removeMyDevice,
  verifyCode,
} from '../api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), delete: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'delete', jest.Mock>;

const SECRET = `test-secret-${'0'.repeat(51)}`;
const HEADERS = { 'X-GuestId-Device': SECRET };

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

afterEach(() => resetApiConfig());

describe('the calls carry the device header, and only on /guest-id/ paths', () => {
  it('asks what this phone is, with the header when there is a secret and without it when there is none', async () => {
    mocked.get.mockResolvedValue({ data: { status: 'approved', email_verified: true, device: { id: 1, name: 'Test Phone' } }, meta: {} });

    await expect(fetchMyDevice(SECRET)).resolves.toMatchObject({ status: 'approved' });
    expect(mocked.get).toHaveBeenLastCalledWith('/guest-id/devices/me', { signal: undefined, headers: HEADERS });

    await fetchMyDevice(null);
    expect(mocked.get).toHaveBeenLastCalledWith('/guest-id/devices/me', { signal: undefined, headers: undefined });
  });

  it('registers without the header: there is no secret yet, and an old one belongs to a refused phone', async () => {
    mocked.post.mockResolvedValue({
      data: { device: { id: 2, name: 'Test Phone', status: 'pending', email_verified: false }, device_secret: SECRET, requires_verification: true },
      meta: {},
    });

    await expect(registerDevice('Test Phone')).resolves.toMatchObject({ device_secret: SECRET });
    expect(mocked.post).toHaveBeenCalledWith('/guest-id/devices', { device_name: 'Test Phone' });
  });

  it('refuses a registration answer that holds no secret', async () => {
    mocked.post.mockResolvedValue({ data: null, meta: { replayed: true } });
    await expect(registerDevice('Test Phone')).rejects.toThrow();
  });

  it('verifies the code and removes the registration with the header', async () => {
    mocked.post.mockResolvedValue({ data: { status: 'pending', email_verified: true }, meta: {} });
    mocked.delete.mockResolvedValue({ data: null, meta: {} });

    await expect(verifyCode(SECRET, '123456')).resolves.toEqual({ status: 'pending', email_verified: true });
    expect(mocked.post).toHaveBeenCalledWith('/guest-id/devices/verify', { code: '123456' }, { headers: HEADERS });

    await removeMyDevice(SECRET);
    expect(mocked.delete).toHaveBeenCalledWith('/guest-id/devices/me', { headers: HEADERS });
  });

  it('reads the guests, the occupancy and the photo records with the header and the day', async () => {
    mocked.get.mockResolvedValueOnce({ data: { guests: [{ room: '1', lastName: 'Test' }] }, meta: {} });
    mocked.get.mockResolvedValueOnce({ data: { occupancy: 80, occupiedRooms: 8, totalRooms: 10 }, meta: {} });
    mocked.get.mockResolvedValueOnce({ data: { photos: [{ filepath: 'a.jpg', room: '1', name: 'Test' }] }, meta: {} });
    const signal = new AbortController().signal;

    await expect(fetchGuests(SECRET, '2026-11-23', signal)).resolves.toEqual([expect.objectContaining({ room: '1', name: 'Test' })]);
    await expect(fetchOccupancy(SECRET, '2026-11-23', signal)).resolves.toMatchObject({ percent: 80, rooms: 8, total: 10 });
    await expect(fetchPhotoRecords(SECRET, signal)).resolves.toEqual([{ key: null, room: '1', name: 'Test', filepath: 'a.jpg' }]);

    expect(mocked.get).toHaveBeenNthCalledWith(1, '/guest-id/guests', { query: { date: '2026-11-23' }, signal, headers: HEADERS });
    expect(mocked.get).toHaveBeenNthCalledWith(2, '/guest-id/occupancy', { query: { date: '2026-11-23' }, signal, headers: HEADERS });
    expect(mocked.get).toHaveBeenNthCalledWith(3, '/guest-id/photos', { query: { date: 'all' }, signal, headers: HEADERS });
  });

  it('never puts the secret in a path or a query', async () => {
    mocked.get.mockResolvedValue({ data: {}, meta: {} });
    await fetchGuests(SECRET, '2026-11-23');
    await fetchOccupancy(SECRET, '2026-11-23');
    await fetchPhotoRecords(SECRET);
    for (const [path, options] of mocked.get.mock.calls) {
      expect(path).not.toContain(SECRET);
      expect(JSON.stringify(options.query)).not.toContain(SECRET);
    }
  });
});

describe('the photo source for expo-image', () => {
  it('points at the photo route with the path encoded', () => {
    expect(photoUrl('guests/2026/room 101.jpg')).toMatch(/\/api\/v1\/guest-id\/photo\?path=guests%2F2026%2Froom%20101\.jpg$/);
  });

  it('carries the sign-in headers and the device header, and the secret is not in the address', async () => {
    configureApi({
      baseUrl: 'https://portal.test/api/v1',
      getToken: () => 'test-bearer',
      getDeviceId: () => 'test-install',
      appVersion: '3.0.0',
      buildNumber: '200',
      platform: 'ios',
    });

    const source = await photoSource(SECRET, 'a/b.jpg');

    expect(source.uri).toContain('/guest-id/photo?path=a%2Fb.jpg');
    expect(source.uri).not.toContain(SECRET);
    expect(source.headers).toMatchObject({
      Authorization: 'Bearer test-bearer',
      'X-GuestId-Device': SECRET,
      'X-Device-Id': 'test-install',
      'X-App-Version': '3.0.0',
    });
  });

  it('cannot let the device header replace the bearer', async () => {
    configureApi({
      baseUrl: 'https://portal.test/api/v1',
      getToken: () => 'test-bearer',
      getDeviceId: () => null,
      appVersion: '3.0.0',
      buildNumber: '200',
      platform: 'ios',
    });
    const source = await photoSource(SECRET, 'a.jpg');
    expect(source.headers.Authorization).toBe('Bearer test-bearer');
  });
});
