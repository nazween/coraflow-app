/**
 * The schemas and the mapper of the Profile module: what `GET /me/profile` may look like, and the rules of the three forms.
 */
import { parseProfile, toProfile } from '../api';
import { createProfilePortal, profileAnswer, TEST_NEW_PHONE_LOCAL } from '../components/portal.testing';
import {
  emailFormSchema,
  internationalNumber,
  localDigits,
  passwordFormSchema,
  phoneCodeSchema,
  phoneProblem,
  profileSchema,
  profileUpdateMetaSchema,
} from '../schemas';

describe('GET /me/profile', () => {
  it('maps a full answer to the shape the screens read', () => {
    const portal = createProfilePortal({
      onIsland: {
        room: { room_number: '214', block: 'B' },
        service_charge: { month: '2026-10', amount: 412.5 },
        city_ledger: { amount: 22, period: { from: '2026-11-21', to: '2026-12-20' } },
      },
      pendingNumber: '+9607000202',
    });
    const profile = parseProfile(profileAnswer(portal));

    expect(profile.user).toMatchObject({
      id: 9004,
      staffId: 'TEST0004',
      name: 'Test Employee',
      email: 'test.employee@example.test',
      phoneNumber: '+9607000101',
      department: 'Test Kitchen',
      position: 'Test Cook',
      role: 'Employee',
      roleLabel: 'Employee',
      joinDate: '2019-03-05',
      birthday: { day: 14, month: 3 },
    });
    expect(profile.verification).toEqual({ emailVerified: true, phoneVerified: true, needsVerification: false });
    expect(profile.pendingPhone).toEqual({ masked: '+960 *** 0202', expiresAt: portal.pendingExpiresAt });
    expect(profile.channel).toBe('whatsapp');
    expect(profile.canChangeContact).toBe(true);
    expect(profile.onIsland).toEqual({
      room: { roomNumber: '214', block: 'B' },
      serviceCharge: { month: '2026-10', amount: 412.5 },
      cityLedger: { amount: 22, period: { from: '2026-11-21', to: '2026-12-20' } },
    });
    expect(profile.links).toEqual({
      privacyPolicy: 'https://portal.example.test/privacy-policy',
      deleteAccount: 'https://portal.example.test/account-deletion',
    });
  });

  it('keeps exactly two channels: whatsapp and none, anything else reads as whatsapp', () => {
    for (const [stored, shown] of [
      ['whatsapp', 'whatsapp'],
      ['none', 'none'],
      ['sms', 'whatsapp'],
      ['both', 'whatsapp'],
      [null, 'whatsapp'],
      [undefined, 'whatsapp'],
    ] as const) {
      const answer = { ...profileAnswer(createProfilePortal()), notification_channel: stored };
      expect(parseProfile(answer).channel).toBe(shown);
    }
  });

  it('is tolerant about everything but the person: a broken part is "not there"', () => {
    const answer = {
      user: { id: '17', staff_id: 'TEST0009', name: 'Test Person', birthday: { day: 40, month: 13 }, join_date: 5, phone_number: '  ' },
      verification: 'nope',
      pending_phone: { masked: '' },
      notification_channel: 7,
      can: null,
      on_island: { room: { room_number: 214 }, service_charge: { month: '2026-10' }, city_ledger: 'x' },
      links: { privacy_policy: 'javascript:alert(1)', delete_account: 'ftp://nope' },
    };
    const profile = parseProfile(answer);

    expect(profile.user.id).toBe(17);
    expect(profile.user.birthday).toBeNull();
    expect(profile.user.joinDate).toBeNull();
    expect(profile.user.phoneNumber).toBeNull();
    expect(profile.user.email).toBeNull();
    expect(profile.verification).toEqual({ emailVerified: false, phoneVerified: false, needsVerification: false });
    expect(profile.pendingPhone).toBeNull();
    expect(profile.channel).toBe('whatsapp');
    expect(profile.canChangeContact).toBe(false);
    expect(profile.onIsland.room).toEqual({ roomNumber: '214', block: null });
    expect(profile.onIsland.serviceCharge).toBeNull();
    expect(profile.onIsland.cityLedger).toBeNull();
    // Only web addresses are ever opened from the profile.
    expect(profile.links).toEqual({ privacyPolicy: null, deleteAccount: null });
  });

  it('is not a profile without a person', () => {
    expect(() => parseProfile({})).toThrow();
    expect(() => parseProfile({ user: { name: 'Test Person' } })).toThrow();
    expect(() => parseProfile(null)).toThrow();
  });

  it('maps through toProfile from an already parsed answer', () => {
    const parsed = profileSchema.parse(profileAnswer(createProfilePortal({ channel: 'none' })));
    expect(toProfile(parsed).channel).toBe('none');
  });

  it('reads the meta of a PATCH', () => {
    expect(profileUpdateMetaSchema.parse({ email_changed: true, avatar_changed: false, verification_email_sent: false })).toEqual({
      email_changed: true,
      avatar_changed: false,
      verification_email_sent: false,
    });
    expect(profileUpdateMetaSchema.parse({})).toEqual({ email_changed: false, avatar_changed: false, verification_email_sent: null });
  });
});

describe('the phone code answer', () => {
  it('reads the seconds and falls back to the website rules', () => {
    expect(phoneCodeSchema.parse({ sent_to: '+960 *** 0202', expires_in: 600, resend_in: 30, changing: true })).toEqual({
      sent_to: '+960 *** 0202',
      expires_in: 600,
      resend_in: 30,
      changing: true,
    });
    expect(phoneCodeSchema.parse({})).toEqual({ sent_to: '', expires_in: 600, resend_in: 30, changing: false });
  });
});

describe('the phone number form', () => {
  it('keeps seven digits, whatever was typed or pasted', () => {
    expect(localDigits('700 0202')).toBe(TEST_NEW_PHONE_LOCAL);
    expect(localDigits('+960 700-0202')).toBe(TEST_NEW_PHONE_LOCAL);
    expect(localDigits('7000202999')).toBe(TEST_NEW_PHONE_LOCAL);
    expect(localDigits('abc')).toBe('');
  });

  it('wants seven digits that start with 7 or 9', () => {
    expect(phoneProblem('')).toMatch(/7 digits/);
    expect(phoneProblem('70002')).toMatch(/7 digits/);
    expect(phoneProblem('1000202')).toMatch(/start with 7 or 9/);
    expect(phoneProblem('7000202')).toBeNull();
    expect(phoneProblem('9000202')).toBeNull();
  });

  it('sends the international form', () => {
    expect(internationalNumber('7000202')).toBe('+9607000202');
  });
});

describe('the e-mail form', () => {
  it('trims, and wants something that looks like an address', () => {
    expect(emailFormSchema.safeParse({ email: '  test.person@example.test ' })).toMatchObject({ success: true, data: { email: 'test.person@example.test' } });
    for (const email of ['', '   ', 'test', 'test@', 'test@example', 'a b@example.test']) {
      expect(emailFormSchema.safeParse({ email }).success).toBe(false);
    }
    expect(emailFormSchema.safeParse({ email: `${'a'.repeat(250)}@example.test` }).success).toBe(false);
  });
});

describe('the password form', () => {
  const valid = { currentPassword: 'current-password-1', password: 'brand-new-pass', passwordConfirmation: 'brand-new-pass' };

  it('accepts eight characters, typed twice, that differ from the current one', () => {
    expect(passwordFormSchema.safeParse(valid).success).toBe(true);
  });

  it('refuses what the server would refuse, and says why', () => {
    const message = (values: object) => {
      const result = passwordFormSchema.safeParse({ ...valid, ...values });
      return result.success ? null : result.error.issues[0]?.message;
    };
    expect(message({ currentPassword: '' })).toMatch(/current password/i);
    expect(message({ password: 'short', passwordConfirmation: 'short' })).toMatch(/at least 8/);
    expect(message({ passwordConfirmation: 'something-else' })).toMatch(/do not match/);
    expect(message({ password: 'current-password-1', passwordConfirmation: 'current-password-1' })).toMatch(/different/);
  });
});
