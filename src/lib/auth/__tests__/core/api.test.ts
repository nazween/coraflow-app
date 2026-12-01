import { ApiError, api } from '@/lib/api';

import {
  deleteDevice,
  getAppSettings,
  getMe,
  parseAppSettings,
  parseLoginPayload,
  parseMe,
  postFirstLoginPassword,
  postLogin,
  postLogout,
  postNewPin,
  postPinLogin,
} from '../../api';
import type { DeviceBody } from '../../types';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { get: jest.fn(), post: jest.fn(), request: jest.fn() },
}));

const mockApi = api as unknown as { get: jest.Mock; post: jest.Mock; request: jest.Mock };

const device: DeviceBody = { id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0', shared: false };

const loginData = {
  token: 'bearer-1',
  token_type: 'Bearer',
  forced: null,
  device_secret: 'secret-1',
  shared_device: false,
  user: { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: 'https://x.test/a.png' },
};

const meData = {
  user: { ...loginData.user, email: null, executive_office: false },
  forced: null,
  shared_device: false,
  signin: { pin: 'active', passkeys: 1, google: false, apple: null, prompt: 'passkey' },
  capabilities: ['home.access', 'exit_pass.create', 'home.access'],
  quick_actions: ['wifi', 5],
  versions: { me: 3, settings: 4 },
};

describe('the endpoints', () => {
  it('postLogin posts the credentials and the device to /auth/login and reads the payload', async () => {
    mockApi.post.mockResolvedValue({ data: loginData, meta: {} });

    const payload = await postLogin({ user_id: 'TEST0001', password: 'pw', device_secret: 's', device });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/login', { user_id: 'TEST0001', password: 'pw', device_secret: 's', device });
    expect(payload).toMatchObject({ token: 'bearer-1', device_secret: 'secret-1', forced: null, shared_device: false });
    expect(payload.user.staff_id).toBe('TEST0001');
  });

  it('postPinLogin posts to /auth/pin', async () => {
    mockApi.post.mockResolvedValue({ data: { ...loginData, device_secret: null }, meta: {} });

    const payload = await postPinLogin({ user_id: 'TEST0001', pin: '123456', device_secret: 's', device });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/pin', { user_id: 'TEST0001', pin: '123456', device_secret: 's', device });
    expect(payload.device_secret).toBeNull();
  });

  it('a sign-in answer without a token is a server error, not a crash later', async () => {
    mockApi.post.mockResolvedValue({ data: { ...loginData, token: '' }, meta: {} });

    await expect(postLogin({ user_id: 'x', password: 'y', device })).rejects.toMatchObject({ code: 'server_error' });
  });

  it('postFirstLoginPassword posts the three fields and answers what is pending', async () => {
    mockApi.post.mockResolvedValue({ data: { forced: 'new_pin' }, meta: {} });

    const forced = await postFirstLoginPassword({ current_password: 'a', password: 'b', password_confirmation: 'b' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/first-login/password', { current_password: 'a', password: 'b', password_confirmation: 'b' });
    expect(forced).toBe('new_pin');
  });

  it('postNewPin posts to /auth/pin/new and reads the secret', async () => {
    mockApi.post.mockResolvedValue({ data: { forced: null, device_secret: 'new-secret' }, meta: {} });

    const answer = await postNewPin({ pin: '482916', pin_confirmation: '482916', device_secret: 'old' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/pin/new', { pin: '482916', pin_confirmation: '482916', device_secret: 'old' });
    expect(answer).toEqual({ forced: null, device_secret: 'new-secret', replayed: false });
  });

  it('postNewPin treats a replayed answer (data null, meta.refetch) as success without a secret', async () => {
    mockApi.post.mockResolvedValue({ data: null, meta: { replayed: true, refetch: true } });

    expect(await postNewPin({ pin: '482916', pin_confirmation: '482916' })).toEqual({ forced: null, device_secret: null, replayed: true });
  });

  it('postNewPin refuses an empty answer that is not a replay', async () => {
    mockApi.post.mockResolvedValue({ data: null, meta: {} });

    await expect(postNewPin({ pin: '482916', pin_confirmation: '482916' })).rejects.toMatchObject({ code: 'server_error' });
  });

  it('getMe reads GET /me', async () => {
    mockApi.get.mockResolvedValue({ data: meData, meta: {} });

    const me = await getMe();

    expect(mockApi.get).toHaveBeenCalledWith('/me');
    expect(me.capabilities).toEqual(['exit_pass.create', 'home.access']);
  });

  it('getAppSettings reads GET /settings/app', async () => {
    mockApi.get.mockResolvedValue({ data: { mode: 'web' }, meta: {} });

    expect((await getAppSettings()).mode).toBe('web');
    expect(mockApi.get).toHaveBeenCalledWith('/settings/app');
  });

  it('postLogout sends POST /auth/logout with the ended session own bearer, silent, with the time cap', async () => {
    mockApi.request.mockResolvedValue({ data: null, meta: {} });

    await postLogout({ token: 'old-bearer', timeoutMs: 5000 });

    expect(mockApi.request).toHaveBeenCalledWith('POST', '/auth/logout', { token: 'old-bearer', silent: true, timeoutMs: 5000 });
  });

  it('deleteDevice sends DELETE /devices/{id} with that bearer, silent', async () => {
    mockApi.request.mockResolvedValue({ data: null, meta: {} });

    await deleteDevice('dev-1', { token: 'old-bearer', timeoutMs: 5000 });

    expect(mockApi.request).toHaveBeenCalledWith('DELETE', '/devices/dev-1', { token: 'old-bearer', silent: true, timeoutMs: 5000 });
  });

  it('an error from the client is passed on unchanged', async () => {
    const error = new ApiError({ status: 422, code: 'validation_failed', message: 'Wrong PIN.', fields: { pin: ['Wrong PIN.'] }, extra: { tries_left: 3 } });
    mockApi.post.mockRejectedValue(error);

    await expect(postPinLogin({ user_id: 'x', pin: '000000', device_secret: 's', device })).rejects.toBe(error);
  });
});

describe('parseMe', () => {
  it('reads the whole answer, sorts and de-duplicates capabilities and drops non-text quick actions', () => {
    const me = parseMe(meData);

    expect(me).toEqual({
      user: { ...loginData.user, email: null, executive_office: false },
      forced: null,
      shared_device: false,
      signin: { pin: 'active', passkeys: 1, google: false, apple: null, prompt: 'passkey' },
      capabilities: ['exit_pass.create', 'home.access'],
      quick_actions: ['wifi'],
      versions: { me: 3, settings: 4 },
    });
  });

  it('reads the forced step and the shared flag', () => {
    expect(parseMe({ ...meData, forced: 'first_login', shared_device: true })).toMatchObject({ forced: 'first_login', shared_device: true });
    expect(parseMe({ ...meData, forced: 'something_else' })?.forced).toBeNull();
  });

  it('grants nothing when capabilities are missing or malformed', () => {
    expect(parseMe({ ...meData, capabilities: undefined })?.capabilities).toEqual([]);
    expect(parseMe({ ...meData, capabilities: 'home.access' })?.capabilities).toEqual([]);
  });

  it('rejects something that is not a me', () => {
    expect(parseMe(null)).toBeNull();
    expect(parseMe('text')).toBeNull();
    expect(parseMe({})).toBeNull();
    expect(parseMe({ ...meData, user: { id: 'x' } })).toBeNull();
  });

  it('survives a half answer with safe defaults', () => {
    const me = parseMe({ user: loginData.user });

    expect(me).toMatchObject({ forced: null, shared_device: false, capabilities: [], quick_actions: [], versions: { me: 0, settings: 0 } });
    expect(me?.signin).toEqual({ pin: 'none', passkeys: null, google: null, apple: null, prompt: null });
  });
});

describe('parseLoginPayload', () => {
  it('needs a token and a person', () => {
    expect(parseLoginPayload(loginData)).not.toBeNull();
    expect(parseLoginPayload({ ...loginData, token: undefined })).toBeNull();
    expect(parseLoginPayload({ ...loginData, user: null })).toBeNull();
    expect(parseLoginPayload(null)).toBeNull();
  });

  it('treats an empty device secret as none', () => {
    expect(parseLoginPayload({ ...loginData, device_secret: '' })?.device_secret).toBeNull();
  });
});

describe('parseAppSettings', () => {
  const full = {
    min_supported: { ios: '3.0.0', android: '3.0.1' },
    latest: { ios: '3.1.0', android: '3.1.0' },
    mode: 'native',
    realtime: { versions: true, socket: false, scheme: 'https', host: 'relay.example.test', port: 443, key: 'pub', poll_seconds: 30 },
    signin: { password: true, pin: true, passkey: false, google: true, apple: false },
    uploads: { max_file_mb: 20, max_image_mb: 5 },
    timezone: 'Indian/Maldives',
    server_time: '2026-11-23T10:00:00+05:00',
  };

  it('reads the answer', () => {
    expect(parseAppSettings(full)).toEqual(full);
  });

  it('reads the idle limit when the server sends one', () => {
    expect(parseAppSettings({ ...full, shared_idle_hours: 8 })?.shared_idle_hours).toBe(8);
    expect(parseAppSettings({ ...full, shared_idle_hours: 0 })).not.toHaveProperty('shared_idle_hours');
  });

  it('reads missing switches as off, so a half answer never turns a feature on', () => {
    const settings = parseAppSettings({});

    expect(settings?.realtime).toMatchObject({ versions: false, socket: false });
    expect(settings?.signin).toMatchObject({ passkey: false, google: false, apple: false });
    expect(settings?.mode).toBe('native');
  });

  it('rejects something that is not an object', () => {
    expect(parseAppSettings(null)).toBeNull();
    expect(parseAppSettings([])).toBeNull();
  });
});
