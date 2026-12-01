// Writes src/modules/index.gen.ts: the list of module manifests the app registry reads.
//
//   node scripts/gen-modules.mjs                 (npm run gen:modules; also runs before start, typecheck and test)
//   node scripts/gen-modules.mjs --dir <folder>  (a different modules folder, used by the scaffold test)
//
// Every src/modules/<id>/module.ts default-exports one manifest. The output has one import per such file,
// sorted by folder name, and exports the array as `modules` (named) and as the default export. With no
// module on disk the array is empty. The output file is generated, gitignored and never edited by hand.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HEADER = `// GENERATED FILE: do not edit and do not commit.
// Written by scripts/gen-modules.mjs (run "npm run gen:modules"). It lists src/modules/<id>/module.ts.
/* eslint-disable */
`;

/** Folder names that hold a module.ts, sorted by plain character order so the result never depends on locale. */
export function findModuleFolders(modulesDir) {
  if (!existsSync(modulesDir)) return [];
  return readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(modulesDir, entry.name, 'module.ts')))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The text of index.gen.ts for the given folder names. */
export function renderIndex(folders) {
  const identifiers = folders.map((folder, i) => `m${i}_${folder.replace(/[^A-Za-z0-9_$]/g, '_')}`);
  const imports = folders.map((folder, i) => `import ${identifiers[i]} from './${folder}/module';`);
  const list = identifiers.length === 0 ? '[] as const' : `[\n  ${identifiers.join(',\n  ')},\n] as const`;
  return `${HEADER}${imports.join('\n')}${imports.length ? '\n\n' : '\n'}export const modules = ${list};\n\nexport default modules;\n`;
}

/** Writes the index (only when the content changed, so file watchers stay quiet). Returns the folder names. */
export function generate(modulesDir) {
  const folders = findModuleFolders(modulesDir);
  const next = renderIndex(folders);
  const target = path.join(modulesDir, 'index.gen.ts');
  const current = existsSync(target) ? readFileSync(target, 'utf8') : null;
  if (current !== next) {
    mkdirSync(modulesDir, { recursive: true });
    writeFileSync(target, next, 'utf8');
  }
  return folders;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const flag = process.argv.indexOf('--dir');
  const modulesDir =
    flag > -1 && process.argv[flag + 1]
      ? path.resolve(process.argv[flag + 1])
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules');
  const folders = generate(modulesDir);
  console.log(`gen-modules: ${folders.length} module${folders.length === 1 ? '' : 's'} -> ${path.join(modulesDir, 'index.gen.ts')}`);
}
