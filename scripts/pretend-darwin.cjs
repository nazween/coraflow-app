// Preloaded by prebuild-smoke.cjs (never used anywhere else).
//
// The Expo CLI refuses to generate the iOS project on Windows: prebuild/resolveOptions.js drops "ios" when
// process.platform is "win32". Changing process.platform for the whole run breaks path handling in glob, so
// this hook removes only that one check from the CLI's own source while Node loads it. If the CLI changes
// and the check is no longer found, it stops with a clear message instead of silently doing nothing.
const Module = require('node:module');
const path = require('node:path');

const TARGET = path.join('prebuild', 'resolveOptions.js');
const CHECK = "process.platform === 'win32' && platforms.includes('ios')";

const originalCompile = Module.prototype._compile;
Module.prototype._compile = function patchedCompile(content, filename) {
  if (filename.endsWith(TARGET)) {
    if (!content.includes(CHECK)) {
      throw new Error(`pretend-darwin: the iOS-on-Windows check was not found in ${filename}; update scripts/pretend-darwin.cjs for this Expo CLI.`);
    }
    content = content.replace(CHECK, 'false');
  }
  return originalCompile.call(this, content, filename);
};
