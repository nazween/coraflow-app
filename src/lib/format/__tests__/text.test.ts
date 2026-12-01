import { initials, isNonLatin, maskPhone } from '../text';

describe('initials', () => {
  const rows: readonly [label: string, name: unknown, expected: string][] = [
    ['first and last name', 'Test Person', 'TP'],
    ['a single name', 'Test', 'T'],
    ['three names use the first and the last', 'Test Middle Person', 'TP'],
    ['lower case becomes upper case', 'test person', 'TP'],
    ['extra spaces', '  Test    Person  ', 'TP'],
    ['tabs and new lines', 'Test\tPerson\n', 'TP'],
    ['a hyphenated first name counts as one word', 'Anne-Marie Person', 'AP'],
    ['an apostrophe inside a word', "O'Test Person", 'OP'],
    ['leading punctuation is skipped', '"Test" (Person)', 'TP'],
    ['a trailing full stop', 'T. Person', 'TP'],
    ['an accented letter', 'Émile Test', 'ÉT'],
    ['a letter that upper-cases to two (ß)', 'ßtest person', 'SP'],
    ['a name that starts with a digit or symbol skips it', '#1 Test Person', 'TP'],
    ['emoji are not letters', '🌴 Test 🌴', 'T'],
    ['Thaana (no case)', 'ޓެސްޓް ޕާސަން', 'ޓޕ'],
    ['Bengali', 'টেস্ট পার্সন', 'টপ'],
    ['Cyrillic', 'тест персон', 'ТП'],
    ['Chinese', '测试 用户', '测用'],
    ['one astral-plane letter keeps its whole character', '𠀀 Test', '𠀀T'],
    ['an empty string', '', ''],
    ['only spaces', '   ', ''],
    ['only symbols', '--- 123', ''],
    ['null', null, ''],
    ['undefined', undefined, ''],
    ['a number', 42, ''],
  ];

  it.each(rows)('%s', (_label, name, expected) => {
    expect(initials(name as string)).toBe(expected);
  });

  it('never gives more than two letters', () => {
    for (const name of ['A', 'A B', 'A B C D E', 'Aa Bb Cc', 'تست یوزر ثالث']) {
      expect(Array.from(initials(name)).length).toBeLessThanOrEqual(2);
    }
  });
});

describe('maskPhone', () => {
  const rows: readonly [label: string, phone: unknown, expected: string][] = [
    ['the plan example', '+9607550114', '+960 ••• 0114'],
    ['spaces are ignored', '+960 755 0114', '+960 ••• 0114'],
    ['dashes and brackets are ignored', '+960-(755)-0114', '+960 ••• 0114'],
    ['the 00 dialling prefix', '009607550114', '+960 ••• 0114'],
    ['a local number with no country code', '7550114', '••• 0114'],
    ['a longer local number', '07550114', '••• 0114'],
    ['one-digit country code (+1)', '+14155550123', '+1 ••• 0123'],
    ['one-digit country code (+7)', '+79161234567', '+7 ••• 4567'],
    ['two-digit country code (+44)', '+447700900123', '+44 ••• 0123'],
    ['two-digit country code (+91)', '+919876543210', '+91 ••• 3210'],
    ['two-digit country code (+94)', '+94771234567', '+94 ••• 4567'],
    ['two-digit country code (+86)', '+8613812345678', '+86 ••• 5678'],
    ['three-digit country code (+880)', '+8801712345678', '+880 ••• 5678'],
    ['three-digit country code (+971)', '+971501234567', '+971 ••• 4567'],
    ['three-digit country code (+353)', '+353871234567', '+353 ••• 4567'],
    ['three-digit country code (+212)', '+212612345678', '+212 ••• 5678'],
    ['five national digits show only the last four', '+960 75501', '+960 ••• 5501'],
    ['four national digits show nothing', '+960 7550', '+960 •••'],
    ['a short local number shows nothing', '7550', '•••'],
    ['letters around a number are ignored', 'tel: +9607550114 ext', '+960 ••• 0114'],
    ['no digits', 'none', ''],
    ['an empty string', '', ''],
    ['null', null, ''],
    ['undefined', undefined, ''],
    ['a number', 9607550114, ''],
  ];

  it.each(rows)('%s', (_label, phone, expected) => {
    expect(maskPhone(phone as string)).toBe(expected);
  });

  it('does not leak any digit but the last four and the country code', () => {
    const masked = maskPhone('+9607550114');
    expect(masked.replace(/\D/g, '')).toBe('9600114');
    expect(masked).not.toContain('755');
  });
});

describe('isNonLatin', () => {
  const nonLatin: readonly [label: string, text: string][] = [
    ['Thaana', 'ބުނެލާށެވެ'],
    ['Thaana with a Latin word', 'Hello ދިވެހި'],
    ['Bengali', 'আপনি কেমন আছেন'],
    ['Cyrillic', 'Привет, как дела?'],
    ['Arabic', 'مرحبا بالعالم'],
    ['Arabic supplement', 'ݐݑݒ'],
    ['Arabic presentation forms', 'ﻣﺮﺣﺒﺎ'],
    ['Chinese', '你好，世界'],
    ['Japanese hiragana', 'こんにちは'],
    ['Japanese katakana', 'コンニチハ'],
    ['Korean', '안녕하세요'],
    ['Thai', 'สวัสดี'],
    ['Devanagari', 'नमस्ते'],
    ['Tamil', 'வணக்கம்'],
    ['Sinhala', 'ආයුබෝවන්'],
    ['Hebrew', 'שלום'],
    ['Greek', 'Γειά σου'],
    ['Armenian', 'Բարեւ'],
    ['Georgian', 'გამარჯობა'],
    ['one non-Latin letter inside English', 'Good morning ж everyone'],
    ['a CJK character beyond the first plane', '𠀀'],
    ['half-width katakana', 'ｱｲｳ'],
  ];

  it.each(nonLatin)('is true for %s', (_label, text) => {
    expect(isNonLatin(text)).toBe(true);
  });

  const latin: readonly [label: string, text: unknown][] = [
    ['plain English', 'Good morning everyone, see you at 7.'],
    ['English with emoji', 'Great shift today 🌴🎉👍 see you!'],
    ['emoji only', '🌴🎉'],
    ['emoji with a variation selector and a joiner', '👨‍👩‍👧 ❤️ ☀️'],
    ['regional-indicator flags', '🇲🇻'],
    ['symbols that look like CJK to a crude range test', '㊗ 〰 ㊙'],
    ['accented Latin', 'Café résumé naïve Zürich Ñandú'],
    ['extended Latin', 'Łódź Đà Nẵng İstanbul'],
    ['digits and punctuation', '12:30 - $412.50 (approx.)!'],
    ['an empty string', ''],
    ['only spaces', '   '],
    ['null', null],
    ['undefined', undefined],
    ['a number', 12345],
  ];

  it.each(latin)('is false for %s', (_label, text) => {
    expect(isNonLatin(text as string)).toBe(false);
  });
});
