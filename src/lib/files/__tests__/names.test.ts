import { extensionForMime, formatBytes, joinUri, mimeForName, sanitizeFileName, uniqueFileName, utiForMime } from '../names';

describe('sanitizeFileName', () => {
  it('keeps a plain name', () => {
    expect(sanitizeFileName('arrivals-2026-11-08.xlsx')).toBe('arrivals-2026-11-08.xlsx');
  });

  it('replaces spaces and punctuation with a hyphen and tidies the result', () => {
    expect(sanitizeFileName('My report (final) #2.pdf')).toBe('My-report-final-2.pdf');
  });

  it('drops folder parts so a name can never leave the downloads folder', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('C:\\Users\\TEST0001\\report.pdf')).toBe('report.pdf');
    expect(sanitizeFileName('a/b/c.csv')).toBe('c.csv');
  });

  it('removes leading dots so the file is never hidden, and collapses runs of dots', () => {
    expect(sanitizeFileName('.hidden.pdf')).toBe('hidden.pdf');
    expect(sanitizeFileName('report...v2..pdf')).toBe('report.v2.pdf');
  });

  it('strips accents and control characters', () => {
    expect(sanitizeFileName('Café\u0000menu\n.pdf')).toBe('Cafe-menu.pdf');
  });

  it('lowercases the extension', () => {
    expect(sanitizeFileName('REPORT.PDF')).toBe('REPORT.pdf');
  });

  it('cuts a long name to 80 characters and keeps the extension', () => {
    const name = sanitizeFileName(`${'a'.repeat(200)}.xlsx`);
    expect(name).toBe(`${'a'.repeat(80)}.xlsx`);
  });

  it('falls back when nothing usable is left', () => {
    expect(sanitizeFileName('')).toBe('download');
    expect(sanitizeFileName('   ')).toBe('download');
    expect(sanitizeFileName('???')).toBe('download');
    expect(sanitizeFileName(undefined)).toBe('download');
    expect(sanitizeFileName(null, { fallback: 'photo' })).toBe('photo');
    expect(sanitizeFileName('???.pdf')).toBe('download.pdf');
  });

  it('adds the extension of the MIME type when the name has none', () => {
    expect(sanitizeFileName('report', { mime: 'application/pdf' })).toBe('report.pdf');
    expect(sanitizeFileName('data', { mime: 'text/csv; charset=utf-8' })).toBe('data.csv');
  });

  it('does not add an extension for an unknown type, and keeps the name it has', () => {
    expect(sanitizeFileName('report', { mime: 'application/x-unknown' })).toBe('report');
    expect(sanitizeFileName('report.dat', { mime: 'application/pdf' })).toBe('report.dat');
  });

  it('does not treat a long tail as an extension', () => {
    expect(sanitizeFileName('version 1.2345678901234')).toBe('version-1.2345678901234');
  });
});

describe('uniqueFileName', () => {
  it('returns the name when it is free', () => {
    expect(uniqueFileName('report.pdf', new Set())).toBe('report.pdf');
  });

  it('numbers a taken name before the extension', () => {
    expect(uniqueFileName('report.pdf', new Set(['report.pdf']))).toBe('report-2.pdf');
    expect(uniqueFileName('report.pdf', new Set(['report.pdf', 'report-2.pdf']))).toBe('report-3.pdf');
  });

  it('compares names without regard to case, as iOS does', () => {
    expect(uniqueFileName('Report.pdf', new Set(['report.pdf']))).toBe('Report-2.pdf');
  });

  it('numbers a name without an extension', () => {
    expect(uniqueFileName('export', new Set(['export']))).toBe('export-2');
  });
});

describe('mime helpers', () => {
  it('maps extensions and types both ways', () => {
    expect(mimeForName('a.pdf')).toBe('application/pdf');
    expect(mimeForName('a.XLSX')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(mimeForName('a.jpeg')).toBe('image/jpeg');
    expect(mimeForName('a.unknown')).toBeNull();
    expect(mimeForName('noext')).toBeNull();
    expect(extensionForMime('image/jpeg')).toBe('jpg');
    expect(extensionForMime('image/png; foo=bar')).toBe('png');
    expect(extensionForMime('application/x-unknown')).toBeNull();
  });

  it('knows the iOS type identifier of the common types', () => {
    expect(utiForMime('application/pdf')).toBe('com.adobe.pdf');
    expect(utiForMime('text/csv')).toBe('public.comma-separated-values-text');
    expect(utiForMime('application/x-unknown')).toBeUndefined();
  });
});

describe('joinUri', () => {
  it('joins with exactly one slash', () => {
    expect(joinUri('file:///cache/downloads/', 'a.pdf')).toBe('file:///cache/downloads/a.pdf');
    expect(joinUri('file:///cache/downloads', 'a.pdf')).toBe('file:///cache/downloads/a.pdf');
  });
});

describe('formatBytes', () => {
  it('writes kilobytes below a megabyte and megabytes above', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(100)).toBe('1 KB');
    expect(formatBytes(812 * 1024)).toBe('812 KB');
    expect(formatBytes(3.44 * 1024 * 1024)).toBe('3.4 MB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');
    expect(formatBytes(Number.NaN)).toBe('0 KB');
  });
});
