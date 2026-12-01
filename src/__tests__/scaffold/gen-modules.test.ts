import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(__dirname, '../../../scripts/gen-modules.mjs');

function run(dir: string): string {
  return execFileSync(process.execPath, [SCRIPT, '--dir', dir], { encoding: 'utf8' });
}

describe('scripts/gen-modules.mjs', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-modules-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const read = () => fs.readFileSync(path.join(dir, 'index.gen.ts'), 'utf8');
  const addModule = (name: string, file = 'module.ts') => {
    fs.mkdirSync(path.join(dir, name), { recursive: true });
    fs.writeFileSync(path.join(dir, name, file), 'export default {};\n');
  };

  it('writes an empty array when there is no module', () => {
    fs.writeFileSync(path.join(dir, '.gitkeep'), '');
    run(dir);
    const out = read();
    expect(out).toContain('export const modules = [] as const;');
    expect(out).toContain('export default modules;');
    expect(out).not.toMatch(/^import /m);
  });

  it('says in its header that the file is generated', () => {
    run(dir);
    expect(read().split('\n')[0]).toMatch(/GENERATED FILE/);
  });

  it('imports every src/modules/*/module.ts, sorted by folder name', () => {
    addModule('wifi');
    addModule('exit_pass');
    addModule('feed');
    run(dir);
    const out = read();
    const imports = out.match(/^import .+ from '.+';$/gm) ?? [];
    expect(imports).toEqual([
      "import m0_exit_pass from './exit_pass/module';",
      "import m1_feed from './feed/module';",
      "import m2_wifi from './wifi/module';",
    ]);
    expect(out).toMatch(/export const modules = \[\n {2}m0_exit_pass,\n {2}m1_feed,\n {2}m2_wifi,\n\] as const;/);
  });

  it('skips folders without a module.ts and plain files', () => {
    addModule('feed');
    addModule('draft', 'notes.md');
    fs.writeFileSync(path.join(dir, 'README.md'), 'x');
    run(dir);
    expect(read()).toContain("from './feed/module'");
    expect(read()).not.toContain('draft');
  });

  it('turns folder names into safe identifiers', () => {
    addModule('guest-id');
    run(dir);
    expect(read()).toContain("import m0_guest_id from './guest-id/module';");
  });

  it('does not rewrite an unchanged file', () => {
    addModule('feed');
    run(dir);
    const before = fs.statSync(path.join(dir, 'index.gen.ts')).mtimeMs;
    run(dir);
    expect(fs.statSync(path.join(dir, 'index.gen.ts')).mtimeMs).toBe(before);
  });

  it('is wired as the pretypecheck, pretest and prestart hooks', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8'));
    expect(pkg.scripts['gen:modules']).toBe('node scripts/gen-modules.mjs');
    for (const hook of ['pretypecheck', 'pretest', 'prestart']) {
      expect(pkg.scripts[hook]).toBe('npm run gen:modules');
    }
  });
});
