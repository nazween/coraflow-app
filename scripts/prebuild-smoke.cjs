// Prebuild smoke for machines where Expo refuses to generate the iOS project (Windows).
//
//   node scripts/prebuild-smoke.cjs            (npm run smoke:prebuild)
//
// `expo prebuild --platform ios` is hard-wired to skip iOS on Windows (it then fails with "At least one platform
// must be enabled"). This script preloads scripts/pretend-darwin.cjs, which removes that one check from the Expo
// CLI, so the config plugins, the Info.plist, entitlements and privacy manifest edits and the Xcode project
// generation all run for real. It passes --no-install, so no CocoaPods step is
// attempted. The generated ios/ folder is gitignored; this script removes it afterwards unless --keep is given.
// The real build runs in CI on a Mac; nothing here needs a Firebase file or any other secret.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const keep = process.argv.includes('--keep');
const preload = path.join(__dirname, 'pretend-darwin.cjs');
const cli = require.resolve('expo/bin/cli', { paths: [root] });

const result = spawnSync(
  process.execPath,
  ['--require', preload, cli, 'prebuild', '--platform', 'ios', '--no-install'],
  { cwd: root, stdio: 'inherit', env: { ...process.env, CI: '1' } },
);

const iosDir = path.join(root, 'ios');
const generated = fs.existsSync(path.join(iosDir, 'CoraFlow.xcodeproj', 'project.pbxproj'));
const ok = result.status === 0 && generated;
console.log(ok ? 'prebuild smoke: ios project generated' : 'prebuild smoke: FAILED, no complete ios project');
if (!keep && fs.existsSync(iosDir)) {
  fs.rmSync(iosDir, { recursive: true, force: true });
}
process.exit(ok ? 0 : 1);
