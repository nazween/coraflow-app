import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const lines = (file: string) =>
  fs
    .readFileSync(path.join(ROOT, file), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim());

describe('repository hygiene', () => {
  it('.gitignore keeps the secret and build entries and ignores the generated module list', () => {
    const entries = lines('.gitignore');
    for (const entry of [
      'node_modules/',
      '.expo/',
      'dist/',
      'ios/',
      'android/',
      '.env',
      '.env.*',
      '*.keystore',
      '*.jks',
      '*.p8',
      '*.p12',
      '*.mobileprovision',
      'google-services.json',
      'GoogleService-Info.plist',
      '.signing/',
      'src/modules/index.gen.ts',
    ]) {
      expect(entries).toContain(entry);
    }
  });

  it('.nvmrc names a Node version for CI', () => {
    expect(lines('.nvmrc')[0]).toMatch(/^v?\d+(\.\d+){0,2}$/);
  });

  it('the CI workflow runs the four checks with Node from .nvmrc and no secrets', () => {
    const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(workflow).toMatch(/push:/);
    expect(workflow).toMatch(/pull_request:/);
    expect(workflow).toMatch(/node-version-file:\s*\.nvmrc/);
    for (const command of ['npm ci', 'npm run typecheck', 'npm run lint', 'npm test', 'npm run check:worklets']) {
      expect(workflow).toContain(command);
    }
    expect(workflow).not.toMatch(/secrets\./);
  });

  it('package.json has the project identity and no packages the plan excludes', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('coraflow');
    expect(pkg.private).toBe(true);
    expect(pkg.main).toBe('expo-router/entry');
    const all = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    // expo-audio is allowed on purpose since 759657e: it plays the app-open chime.
    for (const banned of ['expo-updates', '@livekit/react-native', 'react-native-webrtc', 'expo-callkit-telecom', 'react-native-sse', 'expo-video']) {
      expect(all).not.toContain(banned);
    }
  });
});
