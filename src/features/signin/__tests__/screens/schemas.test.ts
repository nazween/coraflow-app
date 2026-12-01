import {
  cleanStaffId,
  forcedPasswordSchema,
  forcedPinSchema,
  isEasyPin,
  passwordSignInSchema,
  pinProblem,
  pinSignInSchema,
  recoveryPasswordSchema,
  recoveryRequestSchema,
} from '../../schemas';

/** The first message for a field of a failed parse, or undefined. */
function problem(result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }, field: string) {
  return result.error?.issues.find((issue) => issue.path[0] === field)?.message;
}

describe('cleanStaffId', () => {
  it('trims and upper-cases', () => {
    expect(cleanStaffId('  test0001 ')).toBe('TEST0001');
    expect(cleanStaffId('tgi12')).toBe('TGI12');
  });
});

describe('passwordSignInSchema', () => {
  it('takes the joined employee ID as it is and the password exactly as typed', () => {
    const parsed = passwordSignInSchema.safeParse({ employeeId: ' CCM9001 ', password: ' Secret pass ' });
    expect(parsed.success).toBe(true);
    // Not upper-cased: an Other ID such as a shared account is sent as typed, like the website sends it.
    expect(passwordSignInSchema.safeParse({ employeeId: 'sysadmin', password: 'x' }).data).toEqual({ employeeId: 'sysadmin', password: 'x' });
  });

  it('asks for both fields', () => {
    const parsed = passwordSignInSchema.safeParse({ employeeId: '   ', password: '' });
    expect(problem(parsed, 'employeeId')).toBe('Enter your employee ID.');
    expect(problem(parsed, 'password')).toBe('Enter your password.');
  });

  it('refuses an id longer than the server takes (50)', () => {
    const parsed = passwordSignInSchema.safeParse({ employeeId: 'a'.repeat(51), password: 'x' });
    expect(problem(parsed, 'employeeId')).toBe('That employee ID is too long.');
  });
});

describe('pinSignInSchema', () => {
  it.each(['246810', '2468101', '24681012'])('takes the %s digits', (pin) => {
    expect(pinSignInSchema.safeParse({ employeeId: 'CCM9001', pin }).success).toBe(true);
  });

  it.each(['', '24681', '246810123', '24681a', '24 681'])('asks for 6 to 8 digits instead of %j', (pin) => {
    expect(problem(pinSignInSchema.safeParse({ employeeId: 'CCM9001', pin }), 'pin')).toBe('Enter your PIN: 6 to 8 digits.');
  });

  it('asks for the employee ID too', () => {
    expect(problem(pinSignInSchema.safeParse({ employeeId: '', pin: '246810' }), 'employeeId')).toBe('Enter your employee ID.');
  });
});

describe('pinProblem and isEasyPin (the server rules)', () => {
  it.each(['123456', '654321', '12345678', '87654321', '000000', '777777', '11111111'])('%s is too easy', (pin) => {
    expect(isEasyPin(pin)).toBe(true);
    expect(pinProblem(pin)).toBe('That PIN is too easy to guess.');
  });

  it.each(['246810', '135790', '123450', '901234', '12345679', '121212'])('%s is accepted', (pin) => {
    expect(isEasyPin(pin)).toBe(false);
    expect(pinProblem(pin)).toBeNull();
  });

  it.each(['', '12345', '123456789', '12a456', '12 456'])('"%s" is not 6 to 8 digits', (pin) => {
    expect(pinProblem(pin)).toBe('Use 6 to 8 digits.');
  });
});

describe('forcedPasswordSchema', () => {
  const good = { currentPassword: 'Temp-1234', password: 'A better one 9', passwordConfirmation: 'A better one 9' };

  it('accepts a password of 8 or more characters that is confirmed and different', () => {
    expect(forcedPasswordSchema.safeParse(good).success).toBe(true);
    expect(forcedPasswordSchema.safeParse({ ...good, password: 'abcdefgh', passwordConfirmation: 'abcdefgh' }).success).toBe(true);
  });

  it('wants the current password', () => {
    expect(problem(forcedPasswordSchema.safeParse({ ...good, currentPassword: '' }), 'currentPassword')).toBe('Enter your current password.');
  });

  it('wants at least 8 characters', () => {
    const parsed = forcedPasswordSchema.safeParse({ ...good, password: 'short1', passwordConfirmation: 'short1' });
    expect(problem(parsed, 'password')).toBe('The new password must be at least 8 characters.');
  });

  it('wants the confirmation to match', () => {
    const parsed = forcedPasswordSchema.safeParse({ ...good, passwordConfirmation: 'Another one 9' });
    expect(problem(parsed, 'passwordConfirmation')).toBe('The two passwords do not match.');
  });

  it('refuses the current password as the new one', () => {
    const parsed = forcedPasswordSchema.safeParse({ currentPassword: 'Same-pass-1', password: 'Same-pass-1', passwordConfirmation: 'Same-pass-1' });
    expect(problem(parsed, 'password')).toBe('The new password must be different from the current password.');
  });
});

describe('forcedPinSchema', () => {
  it('accepts a good PIN that is confirmed', () => {
    expect(forcedPinSchema.safeParse({ pin: '246810', pinConfirmation: '246810' }).success).toBe(true);
    expect(forcedPinSchema.safeParse({ pin: '24681012', pinConfirmation: '24681012' }).success).toBe(true);
  });

  it('applies the PIN rules', () => {
    expect(problem(forcedPinSchema.safeParse({ pin: '', pinConfirmation: '' }), 'pin')).toBe('Enter your new PIN.');
    expect(problem(forcedPinSchema.safeParse({ pin: '1234', pinConfirmation: '1234' }), 'pin')).toBe('Use 6 to 8 digits.');
    expect(problem(forcedPinSchema.safeParse({ pin: '555555', pinConfirmation: '555555' }), 'pin')).toBe('That PIN is too easy to guess.');
    expect(problem(forcedPinSchema.safeParse({ pin: '123456', pinConfirmation: '123456' }), 'pin')).toBe('That PIN is too easy to guess.');
  });

  it('wants the same PIN twice', () => {
    expect(problem(forcedPinSchema.safeParse({ pin: '246810', pinConfirmation: '246811' }), 'pinConfirmation')).toBe('The two PINs do not match.');
    expect(problem(forcedPinSchema.safeParse({ pin: '246810', pinConfirmation: '' }), 'pinConfirmation')).toBe(
      'Enter your new PIN again to confirm it.',
    );
  });
});

describe('recoveryRequestSchema', () => {
  it('cleans the id and takes WhatsApp or email', () => {
    expect(recoveryRequestSchema.safeParse({ staffId: ' test0002', channel: 'whatsapp' }).data).toEqual({ staffId: 'TEST0002', channel: 'whatsapp' });
    expect(recoveryRequestSchema.safeParse({ staffId: 'TEST0002', channel: 'email' }).success).toBe(true);
    expect(recoveryRequestSchema.safeParse({ staffId: 'TEST0002', channel: 'sms' }).success).toBe(false);
    expect(problem(recoveryRequestSchema.safeParse({ staffId: '', channel: 'email' }), 'staffId')).toBe('Enter your staff ID.');
  });
});

describe('recoveryPasswordSchema (the rule of the reset call)', () => {
  const RULE = 'Use at least 8 characters, with an upper-case letter, a lower-case letter and a number.';

  it('wants 8 characters with an upper-case letter, a lower-case letter and a number', () => {
    expect(recoveryPasswordSchema.safeParse({ password: 'Fresh pass 7', passwordConfirmation: 'Fresh pass 7' }).success).toBe(true);
    for (const weak of ['short1A', 'alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere']) {
      expect(problem(recoveryPasswordSchema.safeParse({ password: weak, passwordConfirmation: weak }), 'password')).toBe(RULE);
    }
  });

  it('wants the confirmation to match', () => {
    expect(
      problem(recoveryPasswordSchema.safeParse({ password: 'Fresh pass 7', passwordConfirmation: 'Fresh pass 8' }), 'passwordConfirmation'),
    ).toBe('The two passwords do not match.');
  });
});
