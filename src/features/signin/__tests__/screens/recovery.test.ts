import { ApiError, api } from '@/lib/api';
import { acceptLogin } from '@/lib/auth';

import { RESEND_AFTER_SECONDS, codeSentMessage, requestResetCode, resetPassword, verifyResetCode } from '../../recovery';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { post: jest.fn() },
}));
jest.mock('@/lib/auth', () => ({
  acceptLogin: jest.fn(),
  isPhoneSharedMode: jest.fn(() => false),
}));
jest.mock('@/lib/device', () => ({
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const mockPost = api.post as jest.Mock;
const mockAccept = acceptLogin as jest.Mock;

const PAYLOAD = {
  token: 'token-for-tests',
  token_type: 'Bearer',
  forced: null,
  device_secret: null,
  shared_device: false,
  user: { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: null, position: null, avatar_url: '' },
};

beforeEach(() => {
  mockPost.mockReset();
  mockAccept.mockReset();
});

describe('requestResetCode', () => {
  it('posts the cleaned staff id and the channel, and answers the enumeration-safe sentence', async () => {
    mockPost.mockResolvedValue({
      data: { requested: true, message: 'If that staff ID is registered, a code has been sent to its email address.', expires_in: 600 },
      meta: {},
    });
    const answer = await requestResetCode({ staffId: ' test0001 ', channel: 'email' });
    expect(mockPost).toHaveBeenCalledWith('/auth/password/otp', { user_id: 'TEST0001', channel: 'email' });
    expect(answer).toEqual({
      message: 'If that staff ID is registered, a code has been sent to its email address.',
      expiresIn: 600,
    });
  });

  it('builds the same sentence itself when the answer carries none', async () => {
    mockPost.mockResolvedValue({ data: null, meta: {} });
    const answer = await requestResetCode({ staffId: 'TEST0001', channel: 'whatsapp' });
    expect(answer.message).toBe(codeSentMessage('whatsapp'));
    expect(answer.message).toBe('If that staff ID is registered, a code has been sent to its WhatsApp number.');
  });

  it('lets a 429 through for the screen to show', async () => {
    mockPost.mockRejectedValue(new ApiError({ status: 429, code: 'rate_limited', message: 'Too many attempts.', retryAfter: 120 }));
    await expect(requestResetCode({ staffId: 'TEST0001', channel: 'email' })).rejects.toMatchObject({ status: 429, retryAfter: 120 });
  });
});

describe('verifyResetCode', () => {
  it('posts the staff id and the code and answers the ticket', async () => {
    mockPost.mockResolvedValue({ data: { reset_ticket: 'ticket-1', expires_in: 600 }, meta: {} });
    await expect(verifyResetCode({ staffId: 'test0001', code: '123450' })).resolves.toEqual({ resetTicket: 'ticket-1', expiresIn: 600 });
    expect(mockPost).toHaveBeenCalledWith('/auth/password/otp/verify', { user_id: 'TEST0001', otp: '123450' });
  });

  it('fails clearly when the answer has no ticket', async () => {
    mockPost.mockResolvedValue({ data: { expires_in: 600 }, meta: {} });
    await expect(verifyResetCode({ staffId: 'TEST0001', code: '123450' })).rejects.toMatchObject({ status: 500, code: 'server_error' });
  });

  it('lets a wrong code (422 fields.otp) through', async () => {
    mockPost.mockRejectedValue(
      new ApiError({ status: 422, code: 'validation_failed', message: 'x', fields: { otp: ['That code is not right, or it has expired. Ask for a new code.'] } }),
    );
    await expect(verifyResetCode({ staffId: 'TEST0001', code: '000000' })).rejects.toMatchObject({ fields: { otp: [expect.any(String)] } });
  });
});

describe('resetPassword', () => {
  it('posts the ticket, both passwords and the device, then hands the payload to acceptLogin as otp_reset', async () => {
    mockPost.mockResolvedValue({ data: PAYLOAD, meta: {} });
    mockAccept.mockResolvedValue({ user: PAYLOAD.user, forced: null, sharedDevice: false, method: 'otp_reset' });

    const result = await resetPassword({ resetTicket: 'ticket-1', password: 'Fresh pass 7', passwordConfirmation: 'Fresh pass 7' });

    expect(mockPost).toHaveBeenCalledWith('/auth/password/reset', {
      reset_ticket: 'ticket-1',
      password: 'Fresh pass 7',
      password_confirmation: 'Fresh pass 7',
      device: { id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0', shared: false },
    });
    expect(mockAccept).toHaveBeenCalledWith(PAYLOAD, 'otp_reset');
    expect(result.method).toBe('otp_reset');
  });

  it('does not sign anyone in when the call fails', async () => {
    mockPost.mockRejectedValue(
      new ApiError({ status: 422, code: 'validation_failed', message: 'x', fields: { reset_ticket: ['This reset link has expired. Ask for a new code.'] } }),
    );
    await expect(resetPassword({ resetTicket: 't', password: 'Fresh pass 7', passwordConfirmation: 'Fresh pass 7' })).rejects.toMatchObject({ status: 422 });
    expect(mockAccept).not.toHaveBeenCalled();
  });

  it('fails clearly when the answer is not a login payload object', async () => {
    mockPost.mockResolvedValue({ data: null, meta: {} });
    await expect(resetPassword({ resetTicket: 't', password: 'Fresh pass 7', passwordConfirmation: 'Fresh pass 7' })).rejects.toMatchObject({ code: 'server_error' });
    expect(mockAccept).not.toHaveBeenCalled();
  });
});

describe('the resend wait', () => {
  it('is 30 seconds', () => {
    expect(RESEND_AFTER_SECONDS).toBe(30);
  });
});
