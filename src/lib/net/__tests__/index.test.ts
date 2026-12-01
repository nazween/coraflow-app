import fs from 'node:fs';
import path from 'node:path';

import * as net from '..';

describe('the net barrel', () => {
  it('exports the online guard of every Wave A module', () => {
    for (const name of ['useIsOnline', 'requireOnline', 'NEEDS_CONNECTION_MESSAGE', 'getNetMonitor', 'setNetMonitor', 'resetNetMonitor']) {
      expect(net).toHaveProperty(name);
    }
  });

  it('keeps the test helper out of the barrel, so the app never bundles it', () => {
    expect(net).not.toHaveProperty('createFakeNetMonitor');
  });
});

describe('what src/lib/net may import', () => {
  const sources = fs
    .readdirSync(path.join(__dirname, '..'))
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .map((file) => [file, fs.readFileSync(path.join(__dirname, '..', file), 'utf8')] as const);

  it('finds its own source files', () => {
    expect(sources.map(([file]) => file).sort()).toEqual(['index.ts', 'monitor.ts', 'requireOnline.ts', 'testing.ts', 'useIsOnline.ts']);
  });

  it.each(sources)('%s imports nothing from modules, features, the shell or the UI kit', (_file, text) => {
    const specifiers = [...text.matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
    for (const specifier of specifiers) {
      expect(specifier).not.toMatch(/^@\/(modules|features|ui|testing)(\/|$)/);
      expect(specifier).not.toMatch(/(^|\/)(modules|features)(\/|$)/);
    }
  });
});
