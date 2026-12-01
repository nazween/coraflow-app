/**
 * Optional Jest environment for tests that call the real Skia API (Skia.Path.Make(), Skia.Color(), ...).
 *
 * The default test environment does not load CanvasKit (about 200 ms and 26 MB per test file), so Skia
 * components render but Skia's factory functions are unavailable there. A test file that needs them opts in
 * with this docblock on its first lines:
 *
 *   /** @jest-environment <rootDir>/scripts/jest-environment-skia.js *\/
 *
 * It is the React Native environment plus the CanvasKit WebAssembly module that Skia's own jest setup
 * (loaded for every test by jest.setup.ts) expects as global.CanvasKit.
 */
const ReactNativeEnv = require('@react-native/jest-preset/jest/react-native-env.js');

module.exports = class SkiaEnvironment extends ReactNativeEnv {
  async setup() {
    await super.setup();
    const CanvasKitInit = require('canvaskit-wasm/bin/full/canvaskit');
    this.global.CanvasKit = await CanvasKitInit({});
  }
};
