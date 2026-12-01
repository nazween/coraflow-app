import fs from 'node:fs';
import path from 'node:path';

import * as format from '..';

describe('the format barrel', () => {
  it('exports the helpers every Wave A module uses', () => {
    for (const name of [
      'formatDate',
      'formatTime',
      'formatDateTime',
      'relativeTime',
      'dayGroup',
      'monthName',
      'MALDIVES_TIME_ZONE',
      'money',
      'initials',
      'maskPhone',
      'isNonLatin',
    ]) {
      expect(format).toHaveProperty(name);
    }
  });

  it('gives the answers the plan promises', () => {
    expect(format.money(412.5, 'USD')).toBe('$412.50');
    expect(format.maskPhone('+9607550114')).toBe('+960 ••• 0114');
    expect(format.initials('Test Person')).toBe('TP');
    expect(format.isNonLatin('ދިވެހި')).toBe(true);
    expect(format.isNonLatin('Hello 🌴')).toBe(false);
    expect(format.formatDate('2026-11-12T08:00:00+05:00')).toBe('12 Nov 2026');
  });
});

describe('what src/lib/format may import', () => {
  const sources = fs
    .readdirSync(path.join(__dirname, '..'))
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .map((file) => [file, fs.readFileSync(path.join(__dirname, '..', file), 'utf8')] as const);

  it('finds its own source files', () => {
    expect(sources.map(([file]) => file).sort()).toEqual(['date.ts', 'index.ts', 'money.ts', 'text.ts']);
  });

  it.each(sources)('%s imports nothing from modules, features or the UI', (_file, text) => {
    const specifiers = [...text.matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
    for (const specifier of specifiers) {
      expect(specifier).not.toMatch(/^@\/(modules|features|ui|testing)(\/|$)/);
      expect(specifier).not.toMatch(/(^|\/)(modules|features)(\/|$)/);
    }
  });
});
