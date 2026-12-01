import {
  COUNTRY_PREFIX,
  GATEWAY_KEY_MAX,
  KEY_SAVED_PLACEHOLDER,
  MESSAGE_INSTANCE_REQUIRED,
  MESSAGE_NUMBER_INVALID,
  MESSAGE_URL_REQUIRED,
  MESSAGE_URL_SCHEME,
  channelsBody,
  exitPassBody,
  formatNumber,
  gatewayBody,
  gatewayFormSchema,
  gatewayToForm,
  localDigits,
  notificationSettingsSchema,
  pairAnswerSchema,
  qrImageUri,
  testAnswerSchema,
  testMessageBody,
  testMessageFormSchema,
  whatsappStatusSchema,
} from '../schemas';

const SETTINGS = {
  channels: { email_enabled: true, whatsapp_enabled: false },
  preferred_mobile_channel: 'whatsapp',
  gateway: { provider: 'evolution', base_url: 'https://gateway.example.test', instance: 'test-instance', key_configured: true },
  exit_pass: { whatsapp_enabled: true, email_enabled: false },
};

describe('the notification settings answer', () => {
  it('reads the four blocks of SET-03', () => {
    expect(notificationSettingsSchema.parse(SETTINGS)).toEqual(SETTINGS);
  });

  it('has no place for a key: only key_configured survives, whatever the server sent', () => {
    const parsed = notificationSettingsSchema.parse({
      ...SETTINGS,
      gateway: { ...SETTINGS.gateway, api_key: 'must-not-appear', evolution_api_key: 'must-not-appear' },
    });
    expect(JSON.stringify(parsed)).not.toContain('must-not-appear');
    expect(parsed.gateway.key_configured).toBe(true);
  });

  it('fills what the server may leave empty', () => {
    const parsed = notificationSettingsSchema.parse({
      ...SETTINGS,
      preferred_mobile_channel: null,
      gateway: { provider: 'evolution', base_url: null, instance: null },
    });
    expect(parsed.preferred_mobile_channel).toBeNull();
    expect(parsed.gateway).toEqual({ provider: 'evolution', base_url: '', instance: '', key_configured: false });
  });

  it('refuses an answer without the switches', () => {
    expect(() => notificationSettingsSchema.parse({ ...SETTINGS, channels: { email_enabled: true } })).toThrow();
    expect(() => notificationSettingsSchema.parse({ ...SETTINGS, exit_pass: undefined })).toThrow();
  });
});

describe('switch bodies carry BOTH booleans of the group', () => {
  it('channels', () => {
    expect(channelsBody(SETTINGS.channels, { email_enabled: false })).toEqual({ email_enabled: false, whatsapp_enabled: false });
    expect(channelsBody(SETTINGS.channels, { whatsapp_enabled: true })).toEqual({ email_enabled: true, whatsapp_enabled: true });
  });

  it('exit pass', () => {
    expect(exitPassBody(SETTINGS.exit_pass, { email_enabled: true })).toEqual({ whatsapp_enabled: true, email_enabled: true });
    expect(exitPassBody(SETTINGS.exit_pass, { whatsapp_enabled: false })).toEqual({ whatsapp_enabled: false, email_enabled: false });
  });
});

describe('the WhatsApp status answer', () => {
  it('reads SET-06', () => {
    const answer = { enabled: true, connected: false, state: 'close', message: 'WhatsApp is disconnected.', checked_at: '2026-11-23T10:00:00+05:00' };
    expect(whatsappStatusSchema.parse(answer)).toEqual(answer);
  });

  it('fills what is missing with "not known"', () => {
    expect(whatsappStatusSchema.parse({})).toEqual({ enabled: false, connected: false, state: 'unknown', message: null, checked_at: null });
  });
});

describe('the pairing answer', () => {
  it('reads the code and the line', () => {
    expect(pairAnswerSchema.parse({ qr_code: 'data:image/png;base64,AAAA', message: 'Scan this code.' })).toEqual({
      qr_code: 'data:image/png;base64,AAAA',
      message: 'Scan this code.',
    });
    expect(pairAnswerSchema.parse({ qr_code: null, message: 'Already connected.' }).qr_code).toBeNull();
  });
});

describe('qrImageUri: only a picture is ever drawn', () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHFq3bQAAAABJRU5ErkJggg==';

  it('keeps a data URI of an image', () => {
    expect(qrImageUri(png)).toBe(png);
    expect(qrImageUri('data:image/jpeg;base64,AAAAAAAA')).toBe('data:image/jpeg;base64,AAAAAAAA');
  });

  it('gives a bare base64 string the PNG header', () => {
    expect(qrImageUri('iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB')).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB');
  });

  it('refuses a link, a script, an empty string and nothing', () => {
    expect(qrImageUri('https://gateway.example.test/qr.png')).toBeNull();
    expect(qrImageUri('data:text/html;base64,AAAA')).toBeNull();
    expect(qrImageUri('javascript:alert(1)')).toBeNull();
    expect(qrImageUri('   ')).toBeNull();
    expect(qrImageUri('')).toBeNull();
    expect(qrImageUri(null)).toBeNull();
  });
});

describe('the test message number', () => {
  it('takes the digits after the prefix, with or without spaces, dashes or a pasted country code', () => {
    expect(localDigits('700 0001')).toBe('7000001');
    expect(localDigits('700-0001')).toBe('7000001');
    expect(localDigits('+960 700 0001')).toBe('7000001');
    expect(localDigits('9607000001')).toBe('7000001');
    expect(localDigits('7000001')).toBe('7000001');
    expect(localDigits('')).toBe('');
  });

  it('shows the number in groups', () => {
    expect(formatNumber('7000001')).toBe('+960 700 0001');
    expect(formatNumber('75')).toBe('+960 75');
  });

  it('wants seven digits and no more, before a real message can start', () => {
    const check = (phone: string, message = '') => testMessageFormSchema.safeParse({ phone, message });
    expect(check('7000001').success).toBe(true);
    expect(check('700 0001').success).toBe(true);
    expect(check('').success).toBe(false);
    expect(check('700000').success).toBe(false);
    expect(check('70000012').success).toBe(false);
    const result = check('12');
    expect(!result.success && result.error.issues[0].message).toBe(MESSAGE_NUMBER_INVALID);
  });

  it('keeps the text to 500 characters', () => {
    expect(testMessageFormSchema.safeParse({ phone: '7000001', message: 'a'.repeat(500) }).success).toBe(true);
    expect(testMessageFormSchema.safeParse({ phone: '7000001', message: 'a'.repeat(501) }).success).toBe(false);
  });

  it('sends the number in international form and leaves an empty text out', () => {
    expect(testMessageBody({ phone: '700 0001', message: '' })).toEqual({ kind: 'message', phone_number: '+9607000001' });
    expect(testMessageBody({ phone: '7000001', message: '   ' })).toEqual({ kind: 'message', phone_number: '+9607000001' });
    expect(testMessageBody({ phone: '7000001', message: ' Hello ' })).toEqual({
      kind: 'message',
      phone_number: '+9607000001',
      message: 'Hello',
    });
    expect(COUNTRY_PREFIX).toBe('+960');
  });
});

describe('the test answer', () => {
  it('reads {ok, message}', () => {
    expect(testAnswerSchema.parse({ ok: true, message: 'Test WhatsApp message sent successfully.' })).toEqual({
      ok: true,
      message: 'Test WhatsApp message sent successfully.',
    });
  });
});

describe('the gateway form', () => {
  const valid = { base_url: 'https://gateway.example.test', instance: 'test-instance', api_key: '' };

  it('starts from the saved address and instance and an EMPTY key, whatever is saved', () => {
    expect(gatewayToForm({ provider: 'evolution', base_url: 'https://a.example.test', instance: 'one', key_configured: true })).toEqual({
      base_url: 'https://a.example.test',
      instance: 'one',
      api_key: '',
    });
  });

  it('accepts a valid form without a key', () => {
    expect(gatewayFormSchema.safeParse(valid).success).toBe(true);
  });

  it('needs an address that starts with http:// or https://', () => {
    const message = (base_url: string) => {
      const result = gatewayFormSchema.safeParse({ ...valid, base_url });
      return result.success ? null : result.error.issues[0].message;
    };
    expect(message('')).toBe(MESSAGE_URL_REQUIRED);
    expect(message('   ')).toBe(MESSAGE_URL_REQUIRED);
    expect(message('gateway.example.test')).toBe(MESSAGE_URL_SCHEME);
    expect(message('ftp://gateway.example.test')).toBe(MESSAGE_URL_SCHEME);
    expect(message('http://gateway.example.test')).toBeNull();
    expect(message('HTTPS://gateway.example.test:8080/base')).toBeNull();
  });

  it('needs an instance', () => {
    const result = gatewayFormSchema.safeParse({ ...valid, instance: '  ' });
    expect(!result.success && result.error.issues[0].message).toBe(MESSAGE_INSTANCE_REQUIRED);
  });

  it('keeps the key to the server limit', () => {
    expect(gatewayFormSchema.safeParse({ ...valid, api_key: 'k'.repeat(GATEWAY_KEY_MAX) }).success).toBe(true);
    expect(gatewayFormSchema.safeParse({ ...valid, api_key: 'k'.repeat(GATEWAY_KEY_MAX + 1) }).success).toBe(false);
  });

  it('leaves the key out of the body when it is empty (the server then keeps the saved one)', () => {
    expect(gatewayBody({ base_url: ' https://gateway.example.test ', instance: ' test-instance ', api_key: '   ' })).toEqual({
      base_url: 'https://gateway.example.test',
      instance: 'test-instance',
    });
  });

  it('sends a typed key, and never a provider', () => {
    const body = gatewayBody({ ...valid, api_key: ' new-key ' });
    expect(body).toEqual({ base_url: 'https://gateway.example.test', instance: 'test-instance', api_key: 'new-key' });
    expect(Object.keys(body)).not.toContain('provider');
  });

  it('says that a key is saved without showing any of it', () => {
    expect(KEY_SAVED_PLACEHOLDER).toBe('Saved · type to replace');
  });
});
