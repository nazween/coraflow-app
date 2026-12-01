import manifest from '../module';

/**
 * The manifest the screen tests install. It is the real manifest with one change: nothing of the module is written to the disk
 * cache. The harness gives every test the same signed-in person, and the cache is saved a second after it changes, so a save that
 * fires after a test has ended would hand that test's trips to a later test. (That the real module is saved on the phone is
 * pinned in module.test.ts, on the real manifest.)
 */
export const testManifest = { ...manifest, persist: false };
