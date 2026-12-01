import {
  DEFAULT_PORT,
  MESSAGE_FROM_INVALID,
  MESSAGE_HOST_REQUIRED,
  MESSAGE_HOST_SHAPE,
  MESSAGE_NAME_REQUIRED,
  MESSAGE_PORT_RANGE,
  MESSAGE_PORT_REQUIRED,
  PASSWORD_MAX,
  PASSWORD_SAVED_PLACEHOLDER,
  mailBody,
  mailFormSchema,
  mailSettingsSchema,
  mailToForm,
  testAnswerSchema,
  type MailFormValues,
} from '../schemas';

const ANSWER = {
  smtp_host: 'mail.example.test',
  smtp_port: 587,
  smtp_encryption: 'tls',
  smtp_username: 'sender',
  from_email: 'portal@example.test',
  from_name: 'Test Resort',
  password_configured: true,
  source: 'database',
};

const VALID: MailFormValues = {
  smtp_host: 'mail.example.test',
  smtp_port: '587',
  smtp_encryption: 'tls',
  smtp_username: 'sender',
  smtp_password: '',
  from_email: 'portal@example.test',
  from_name: 'Test Resort',
};

/** The first message of the first refused field, or null when the form is valid. */
function refusal(values: Partial<MailFormValues>): { field: string; message: string } | null {
  const result = mailFormSchema.safeParse({ ...VALID, ...values });
  if (result.success) return null;
  const [issue] = result.error.issues;
  return { field: String(issue.path[0]), message: issue.message };
}

describe('the settings answer', () => {
  it('reads SET-10', () => {
    expect(mailSettingsSchema.parse(ANSWER)).toEqual(ANSWER);
  });

  it('has no place for a password: only password_configured survives', () => {
    const parsed = mailSettingsSchema.parse({ ...ANSWER, smtp_password: 'must-not-appear', password: 'must-not-appear' });
    expect(JSON.stringify(parsed)).not.toContain('must-not-appear');
    expect(parsed.password_configured).toBe(true);
  });

  it('fills what the server may leave empty', () => {
    const parsed = mailSettingsSchema.parse({ smtp_host: null, smtp_port: null, smtp_encryption: null, smtp_username: null, from_email: null, from_name: null });
    expect(parsed).toEqual({
      smtp_host: '',
      smtp_port: DEFAULT_PORT,
      smtp_encryption: 'none',
      smtp_username: '',
      from_email: '',
      from_name: '',
      password_configured: false,
      source: null,
    });
  });

  it('accepts the port as text, and the encryption in any letter case', () => {
    expect(mailSettingsSchema.parse({ ...ANSWER, smtp_port: '465', smtp_encryption: 'SSL' })).toMatchObject({ smtp_port: 465, smtp_encryption: 'ssl' });
  });

  it('shows an encryption it does not know as none, never as a value the form cannot send', () => {
    expect(mailSettingsSchema.parse({ ...ANSWER, smtp_encryption: 'starttls' }).smtp_encryption).toBe('none');
  });
});

describe('the form', () => {
  it('accepts the starting values', () => {
    expect(refusal({})).toBeNull();
  });

  it('wants a host of letters, digits, dots and hyphens: no protocol, no path', () => {
    expect(refusal({ smtp_host: '' })).toEqual({ field: 'smtp_host', message: MESSAGE_HOST_REQUIRED });
    expect(refusal({ smtp_host: '   ' })).toEqual({ field: 'smtp_host', message: MESSAGE_HOST_REQUIRED });
    expect(refusal({ smtp_host: 'smtp://mail.example.test' })).toEqual({ field: 'smtp_host', message: MESSAGE_HOST_SHAPE });
    expect(refusal({ smtp_host: 'mail.example.test/path' })).toEqual({ field: 'smtp_host', message: MESSAGE_HOST_SHAPE });
    expect(refusal({ smtp_host: 'mail example.test' })).toEqual({ field: 'smtp_host', message: MESSAGE_HOST_SHAPE });
    expect(refusal({ smtp_host: 'mail.example.test:587' })).toEqual({ field: 'smtp_host', message: MESSAGE_HOST_SHAPE });
    expect(refusal({ smtp_host: 'smtp-1.mail.example.test' })).toBeNull();
    expect(refusal({ smtp_host: 'a'.repeat(254) })?.field).toBe('smtp_host');
  });

  it('wants a port from 1 to 65535', () => {
    expect(refusal({ smtp_port: '' })).toEqual({ field: 'smtp_port', message: MESSAGE_PORT_REQUIRED });
    expect(refusal({ smtp_port: '0' })).toEqual({ field: 'smtp_port', message: MESSAGE_PORT_RANGE });
    expect(refusal({ smtp_port: '65536' })).toEqual({ field: 'smtp_port', message: MESSAGE_PORT_RANGE });
    expect(refusal({ smtp_port: '25.5' })).toEqual({ field: 'smtp_port', message: MESSAGE_PORT_RANGE });
    expect(refusal({ smtp_port: 'abc' })).toEqual({ field: 'smtp_port', message: MESSAGE_PORT_RANGE });
    expect(refusal({ smtp_port: '1' })).toBeNull();
    expect(refusal({ smtp_port: '65535' })).toBeNull();
  });

  it('takes only TLS, SSL or none', () => {
    for (const smtp_encryption of ['tls', 'ssl', 'none'] as const) expect(refusal({ smtp_encryption })).toBeNull();
    expect(refusal({ smtp_encryption: 'starttls' as never })?.field).toBe('smtp_encryption');
  });

  it('lets the username be empty (some servers need none) but not endless', () => {
    expect(refusal({ smtp_username: '' })).toBeNull();
    expect(refusal({ smtp_username: 'u'.repeat(256) })?.field).toBe('smtp_username');
  });

  it('lets the password be empty (keep the saved one) up to the server limit, and does not trim it', () => {
    expect(refusal({ smtp_password: '' })).toBeNull();
    expect(refusal({ smtp_password: 'p'.repeat(PASSWORD_MAX) })).toBeNull();
    expect(refusal({ smtp_password: 'p'.repeat(PASSWORD_MAX + 1) })?.field).toBe('smtp_password');
    expect(mailFormSchema.parse({ ...VALID, smtp_password: ' spaced ' }).smtp_password).toBe(' spaced ');
  });

  it('wants a valid from address and a from name', () => {
    expect(refusal({ from_email: '' })?.field).toBe('from_email');
    expect(refusal({ from_email: 'not-an-address' })).toEqual({ field: 'from_email', message: MESSAGE_FROM_INVALID });
    expect(refusal({ from_email: 'two words@example.test' })).toEqual({ field: 'from_email', message: MESSAGE_FROM_INVALID });
    expect(refusal({ from_email: 'portal@example' })).toEqual({ field: 'from_email', message: MESSAGE_FROM_INVALID });
    expect(refusal({ from_name: '  ' })).toEqual({ field: 'from_name', message: MESSAGE_NAME_REQUIRED });
  });
});

describe('what the form starts from and what it sends', () => {
  it('starts from the saved values with the port as text and an EMPTY password, whatever is saved', () => {
    expect(mailToForm(mailSettingsSchema.parse(ANSWER))).toEqual(VALID);
  });

  it('sends the port as a number and leaves the password out when it is empty', () => {
    const body = mailBody({ ...VALID, smtp_host: ' mail.example.test ', smtp_port: ' 465 ', smtp_encryption: 'ssl' });
    expect(body).toEqual({
      smtp_host: 'mail.example.test',
      smtp_port: 465,
      smtp_encryption: 'ssl',
      smtp_username: 'sender',
      from_email: 'portal@example.test',
      from_name: 'Test Resort',
    });
    expect(Object.keys(body)).not.toContain('smtp_password');
  });

  it('sends a typed password exactly as typed', () => {
    expect(mailBody({ ...VALID, smtp_password: ' new password ' }).smtp_password).toBe(' new password ');
  });

  it('sends an emptied username (the server stores it as empty)', () => {
    expect(mailBody({ ...VALID, smtp_username: '   ' }).smtp_username).toBe('');
  });

  it('says that a password is saved without showing any of it', () => {
    expect(PASSWORD_SAVED_PLACEHOLDER).toBe('Saved · type to replace');
  });
});

describe('the test answer', () => {
  it('reads {ok, message}', () => {
    expect(testAnswerSchema.parse({ ok: true, message: 'Test email sent to your own address.' })).toEqual({
      ok: true,
      message: 'Test email sent to your own address.',
    });
  });
});
