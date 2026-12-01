import fs from 'node:fs';
import path from 'node:path';

const MODULE = path.join(__dirname, '..');
const ROUTES = path.join(__dirname, '..', '..', '..', 'app', 'm', 'career');

/** Every source file of the module and its route files (not the tests, and not the test fixtures). */
function sources(): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || entry.name === 'testing') continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        out.push({ file: path.relative(MODULE, full), text: fs.readFileSync(full, 'utf8') });
      }
    }
  };
  walk(MODULE);
  walk(ROUTES);
  return out;
}

/** The code of a file without its comment lines, which are allowed to name what the code must not use. */
function codeOf(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
}

describe('the bearer token', () => {
  it('is read through getAccessToken of "@/lib/api" only, and only for the CV download', () => {
    for (const { file, text } of sources()) {
      const code = codeOf(text);
      expect(code).not.toMatch(/secure-?store|SecureStore|getSession|useSession|AsyncStorage/i);
      expect(code).not.toMatch(/['"]Authorization['"]|Bearer/);
      const mentions = code.match(/\b\w*[Tt]oken\w*\b/g) ?? [];
      if (file.endsWith('ApplicantScreen.tsx')) {
        expect(new Set(mentions)).toEqual(new Set(['getAccessToken', 'getToken']));
      } else {
        expect({ file, mentions }).toEqual({ file, mentions: [] });
      }
    }
  });
});

describe('the applicant', () => {
  it('has no IP address anywhere in the module: not in a schema, a screen, a key or a request', () => {
    for (const { file, text } of sources()) {
      expect(`${file}: ${codeOf(text)}`).not.toMatch(/ip_address|ipAddress|\bip\b|remote_addr/i);
    }
  });

  it('never keeps the stored CV file name or a path', () => {
    for (const { text } of sources()) {
      expect(codeOf(text)).not.toMatch(/cv_upload|cv_path|cv_file/);
    }
  });
});

describe('the interface', () => {
  it('hard-codes no colour', () => {
    for (const { file, text } of sources()) {
      expect(`${file}: ${codeOf(text)}`).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
  });

  it('imports no other module', () => {
    for (const { file, text } of sources()) {
      const imports = text.match(/from '@\/modules\/[^']+'/g) ?? [];
      const foreign = imports.filter((line) => !line.includes("'@/modules/career/"));
      expect({ file, foreign }).toEqual({ file, foreign: [] });
    }
  });
});
