// Jest global setup: makes sure src/modules/index.gen.ts exists, so `npx jest <path>` works on a fresh clone
// without going through `npm test` (whose pretest hook runs the same generator).
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = async function globalSetup() {
  const generator = await import(pathToFileURL(path.join(__dirname, 'gen-modules.mjs')).href);
  generator.generate(path.resolve(__dirname, '..', 'src', 'modules'));
};
